import os
import io
import json
import secrets
from datetime import datetime, timezone
from functools import wraps

import pandas as pd
from flask import (
    Flask, render_template, request, redirect,
    url_for, flash, session, send_file
)
from werkzeug.utils import secure_filename
from dotenv import load_dotenv

# ---- Your existing utilities ----
from utils.ocr import OCR_Gemini_Model
from utils.grader import GradeWithKeywords, GradewithNoKeywords, GradeUsingLLM

# ---- Firebase / Firestore ----
import firebase_admin
from firebase_admin import credentials, firestore

# ---- MongoDB / GridFS ----
from pymongo import MongoClient
import gridfs
from bson import ObjectId


# =====================================================================================
# App setup
# =====================================================================================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))

app = Flask(__name__)
# Keep sessions stable across restarts (fall back to random in dev if not provided)
app.secret_key = os.getenv("SECRET_KEY") or secrets.token_hex(16)

# -------------------------------------------------------------------------------------
# Firestore init (expects CP/firebase-key.json)
# -------------------------------------------------------------------------------------
FIREBASE_KEY = os.path.join(BASE_DIR, "automated-grading-system-8116e-firebase-adminsdk-fbsvc-8f3080d813.json")
if not os.path.exists(FIREBASE_KEY):
    raise RuntimeError(
        "firebase-key.json not found in project root. "
        "Download a Service Account key from Firebase Console → Project Settings → Service Accounts."
    )

if not firebase_admin._apps:
    cred = credentials.Certificate(FIREBASE_KEY)
    firebase_admin.initialize_app(cred)

db = firestore.client()

# Collections
TEACHERS_COL = "teachers"
SUBMISSIONS_COL = "submissions"

# -------------------------------------------------------------------------------------
# MongoDB + GridFS init (expects MONGO_URI in .env)
# -------------------------------------------------------------------------------------
MONGO_URI = os.getenv("MONGO_URI")
if not MONGO_URI:
    raise RuntimeError("MONGO_URI not set in .env (MongoDB Atlas connection string).")

mongo_client = MongoClient(MONGO_URI)
mongo_db = mongo_client.get_database()  # use DB from URI
fs = gridfs.GridFS(mongo_db)


# =====================================================================================
# Helpers
# =====================================================================================
def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if "teacher_id" not in session:
            flash("Please login first", "danger")
            return redirect(url_for("login"))
        return f(*args, **kwargs)
    return decorated_function


def _firestore_doc_to_dict(doc_snap):
    """Attach Firestore doc id to dict."""
    data = doc_snap.to_dict()
    data["id"] = doc_snap.id
    return data


def get_teacher_by_email(email: str):
    """Return teacher doc dict if exists else None."""
    q = db.collection(TEACHERS_COL).where("email", "==", email).limit(1).stream()
    for doc in q:
        return _firestore_doc_to_dict(doc)
    return None


def create_teacher(name: str, email: str, password: str):
    """Create teacher in Firestore; returns its document id."""
    doc_ref = db.collection(TEACHERS_COL).document()
    doc_ref.set({
        "name": name,
        "email": email,
        # NOTE: plaintext for parity with your current code; consider hashing in production
        "password": password,
        "created_at": datetime.now(timezone.utc).isoformat()
    })
    return doc_ref.id


def list_teacher_submissions(teacher_id: str):
    """Fetch submissions for current teacher ordered by upload_date DESC."""
    q = (
        db.collection(SUBMISSIONS_COL)
        .where("teacher_id", "==", teacher_id)
        .order_by("upload_date", direction=firestore.Query.DESCENDING)
        .stream()
    )
    rows = []
    for d in q:
        rows.append(_firestore_doc_to_dict(d))
    return rows


def get_submission(submission_id: str):
    """Fetch a single submission by Firestore doc id."""
    doc_ref = db.collection(SUBMISSIONS_COL).document(submission_id)
    snap = doc_ref.get()
    if not snap.exists:
        return None
    return _firestore_doc_to_dict(snap)


def update_submission(submission_id: str, updates: dict):
    db.collection(SUBMISSIONS_COL).document(submission_id).update(updates)


def delete_submission(submission_id: str):
    db.collection(SUBMISSIONS_COL).document(submission_id).delete()


def put_file_to_gridfs(file_like, filename: str, content_type: str):
    """Store a file-like object or Werkzeug FileStorage in GridFS; return string id."""
    # If FileStorage provided, use .stream; otherwise assume file_like is bytes/BytesIO
    if hasattr(file_like, "stream"):
        _id = fs.put(file_like.stream, filename=filename, content_type=content_type)
    else:
        _id = fs.put(file_like, filename=filename, content_type=content_type)
    return str(_id)


def get_gridfs_file(file_id: str):
    """Return GridFS file object; caller must handle exceptions."""
    return fs.get(ObjectId(file_id))


def delete_gridfs_file(file_id: str):
    try:
        fs.delete(ObjectId(file_id))
    except Exception:
        pass


# =====================================================================================
# Routes
# =====================================================================================
@app.route("/")
def index():
    if "teacher_id" in session:
        return redirect(url_for("dashboard"))
    return render_template("index.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        email = request.form["email"].strip()
        password = request.form["password"].strip()

        teacher = get_teacher_by_email(email)
        if teacher and teacher.get("password") == password:
            session["teacher_id"] = teacher["id"]     # Firestore doc id
            session["teacher_name"] = teacher["name"]
            flash("Login successful!", "success")
            return redirect(url_for("dashboard"))

        flash("Invalid email or password", "danger")
    return render_template("login.html")


@app.route("/signup", methods=["GET", "POST"])
def signup():
    if request.method == "POST":
        name = request.form["name"].strip()
        email = request.form["email"].strip()
        password = request.form["password"].strip()

        existing = get_teacher_by_email(email)
        if existing:
            flash("Email already registered", "danger")
            return render_template("signup.html")

        tid = create_teacher(name, email, password)
        flash("Account created successfully! Please login.", "success")
        return redirect(url_for("login"))

    return render_template("signup.html")


@app.route("/logout")
def logout():
    session.clear()
    flash("Logged out successfully", "info")
    return redirect(url_for("index"))


@app.route("/dashboard")
@login_required
def dashboard():
    teacher_id = session["teacher_id"]
    students = list_teacher_submissions(teacher_id)
    # Keep compatibility with your templates: they expect fields like:
    # id, name, roll_number, filename, uploaded_at, evaluated, total_score, etc.
    return render_template("dashboard.html", students=students)


@app.route("/add_student", methods=["GET", "POST"])
@login_required
def add_student():
    if request.method == "POST":
        name = request.form["name"].strip()
        roll_number = request.form["roll_number"].strip()

        if "answer_sheet" not in request.files:
            flash("No file uploaded", "danger")
            return redirect(request.url)

        file = request.files["answer_sheet"]
        if file.filename == "":
            flash("No file selected", "danger")
            return redirect(request.url)

        if file:
            ts = datetime.now().strftime("%Y%m%d%H%M%S")
            safe_name = secure_filename(file.filename)
            filename = f"{ts}_{safe_name}"

            # 1) Store uploaded file in GridFS
            file_id = put_file_to_gridfs(file, filename=filename, content_type=file.mimetype)

            # 2) Store submission metadata in Firestore
            doc_ref = db.collection(SUBMISSIONS_COL).document()
            doc_ref.set({
                "name": name,
                "roll_number": roll_number,
                "file_id": file_id,              # GridFS id (string)
                "filename": filename,
                "uploaded_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                "upload_date": datetime.now(timezone.utc).isoformat(),  # for ordering
                "teacher_id": session["teacher_id"],
                "evaluated": False,
                # Fields below will be added after evaluation
                # "total_score": ...,
                # "max_score": ...,
                # "report_file_id": ...,
                # "report_filename": ...,
                # "evaluation_date": ...,
            })

            flash("Student added successfully", "success")
            return redirect(url_for("dashboard"))

    return render_template("add_student.html")


@app.route("/download/<file_id>")
@login_required
def download(file_id):
    """Download original uploaded file from GridFS."""
    try:
        gfile = get_gridfs_file(file_id)
        return send_file(
            io.BytesIO(gfile.read()),
            as_attachment=True,
            download_name=gfile.filename
        )
    except Exception:
        flash("File not found.", "danger")
        return redirect(url_for("dashboard"))


@app.route("/evaluate/<string:student_id>", methods=["GET", "POST"])
@login_required
def evaluate(student_id):
    student = get_submission(student_id)
    if not student:
        flash("Student not found", "danger")
        return redirect(url_for("dashboard"))

    extracted_answers = []

    if request.method == "GET":
        # Load file from GridFS and run minimal OCR to preview
        try:
            gfile = get_gridfs_file(student["file_id"])
            file_bytes = io.BytesIO(gfile.read())
            file_bytes.seek(0)
            # Your OCR expects a file-like object
            extracted_answers = OCR_Gemini_Model(file_bytes, filename=student["filename"], edit=False)
        except Exception as e:
            flash(f"Error extracting answers: {str(e)}", "warning")

        return render_template("evaluate.html", student=student, extracted_answers=extracted_answers)

    # POST: grade now
    model_answers = request.form["model_answers"].strip().split("---")
    keywords = request.form["keywords"].strip().splitlines() if request.form.get("keywords") else []
    apply_ocr_correction = "ocr_correction" in request.form

    # 1) Fetch file from GridFS for OCR
    gfile = get_gridfs_file(student["file_id"])
    file_bytes = io.BytesIO(gfile.read())
    file_bytes.seek(0)

    # 2) Extract answers using OCR
    extracted_answers = OCR_Gemini_Model(file_bytes, edit=apply_ocr_correction)

    # 3) Grade each answer
    total_score = 0.0
    report_data = []

    for i, student_ans in enumerate(extracted_answers):
        model_ans = model_answers[i] if i < len(model_answers) else ""
        key_line = keywords[i] if i < len(keywords) else ""

        method = request.form.get(f"method_{i}", "LLM")

        if method == "LLM":
            score = GradeUsingLLM(student_ans, model_ans)
            method_name = "LLM (AI-based)"
        elif method == "Keywords" and key_line:
            score = GradeWithKeywords(student_ans, model_ans, key_line)
            method_name = "Keywords"
        else:
            score = GradewithNoKeywords(student_ans, model_ans)
            method_name = "Only Similarity"

        total_score += float(score)
        report_data.append({
            "Page": i + 1,
            "Extracted Answer": student_ans,
            "Model Answer": model_ans,
            "Keywords": key_line,
            "Method": method_name,
            "Score": round(float(score), 2)
        })

    # 4) Create CSV report in-memory, upload to GridFS
    df = pd.DataFrame(report_data)
    csv_bytes = df.to_csv(index=False).encode("utf-8")
    report_filename = f"report_{student_id}_{datetime.now().strftime('%Y%m%d%H%M%S')}.csv"
    report_file_id = put_file_to_gridfs(
        io.BytesIO(csv_bytes),
        filename=report_filename,
        content_type="text/csv"
    )

    # 5) Update submission doc
    updates = {
        "evaluated": True,
        "total_score": round(total_score, 2),
        "max_score": len(extracted_answers) * 10,
        "report_file_id": report_file_id,
        "report_filename": report_filename,
        "evaluation_date": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    }
    update_submission(student_id, updates)

    # Merge for template convenience
    student.update(updates)

    return render_template(
        "evaluation_result.html",
        student=student,
        report_data=report_data,
        show_dashboard_button=True
    )


@app.route("/delete/<string:student_id>", methods=["POST"])
@login_required
def delete_student(student_id):
    student = get_submission(student_id)
    if not student:
        flash("Student not found.", "danger")
        return redirect(url_for("dashboard"))

    try:
        # Delete original file from GridFS
        if student.get("file_id"):
            delete_gridfs_file(student["file_id"])
        # Delete report from GridFS (if any)
        if student.get("report_file_id"):
            delete_gridfs_file(student["report_file_id"])

        # Delete Firestore doc
        delete_submission(student_id)
        flash("Student deleted successfully.", "success")
    except Exception as e:
        flash("Error deleting student: " + str(e), "danger")

    return redirect(url_for("dashboard"))


@app.route("/evaluation_result/<string:student_id>", methods=["GET", "POST"])
@login_required
def evaluation_result(student_id):
    student = get_submission(student_id)
    if not student or not student.get("evaluated", False):
        flash("No evaluation found for this student", "danger")
        return redirect(url_for("dashboard"))

    if request.method == "POST":
        action = request.form.get("action")

        if action == "regenerate_report":
            # If you add logic to regenerate, place here.
            flash("Report regenerated successfully", "success")
            return redirect(url_for("evaluation_result", student_id=student_id))

        elif action == "update_score":
            new_score_raw = request.form.get("new_score", "0")
            try:
                new_score = float(new_score_raw)
            except ValueError:
                new_score = 0.0

            update_submission(student_id, {"total_score": new_score})
            # Keep local dict consistent for the current render
            student["total_score"] = new_score

            flash("Score updated successfully", "success")
            return redirect(url_for("evaluation_result", student_id=student_id))

    # Read CSV report from GridFS
    report_data = []
    try:
        gfile = get_gridfs_file(student["report_file_id"])
        buf = io.BytesIO(gfile.read())
        buf.seek(0)
        report_df = pd.read_csv(buf)
        report_data = report_df.to_dict("records")
    except Exception:
        # If report missing or corrupted, show empty table
        report_data = []

    return render_template(
        "evaluation_result.html",
        student=student,
        report_data=report_data,
        show_dashboard_button=True
    )


@app.route("/download_report/<string:student_id>")
@login_required
def download_report(student_id):
    student = get_submission(student_id)
    if not student or not student.get("report_file_id"):
        flash("Report not found", "danger")
        return redirect(url_for("dashboard"))

    try:
        gfile = get_gridfs_file(student["report_file_id"])
        return send_file(
            io.BytesIO(gfile.read()),
            mimetype="text/csv",
            as_attachment=True,
            download_name=f"evaluation_report_{student['name']}_{student['roll_number']}.csv"
        )
    except Exception:
        flash("Report download failed", "danger")
        return redirect(url_for("dashboard"))


# =====================================================================================
# Main
# =====================================================================================
if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False
    )