import google.generativeai as genai
from sentence_transformers import SentenceTransformer
from sklearn.metrics.pairwise import cosine_similarity
import re
from langchain_ollama import OllamaLLM

sbert_model = SentenceTransformer("all-MiniLM-L6-v2")
ollamallm = OllamaLLM(model='llama3.2:3b')

def calculate_similarity(student_answer, model_answer):
    student_embedding = sbert_model.encode(student_answer)
    model_embedding = sbert_model.encode(model_answer)
    return cosine_similarity([student_embedding], [model_embedding])[0][0]

def calculate_keyword_score(student_answer, keywords):
    keyword_list = [k.strip().lower() for k in keywords.split(',')]
    student_answer = student_answer.lower()
    matched = sum(k in student_answer for k in keyword_list)
    return (matched / len(keyword_list)) if keyword_list else 0

def GradeWithKeywords(student_answer, model_answer, keywords):
    sim_score = calculate_similarity(student_answer, model_answer)
    key_score = calculate_keyword_score(student_answer, keywords)
    return sim_score * 8 + key_score * 2

def GradewithNoKeywords(student_answer, model_answer):
    return calculate_similarity(student_answer, model_answer) * 10

def GradeUsingLLM(student_answer, model_answer, max_marks=10):
    model = genai.GenerativeModel(model_name="gemini-2.0-flash")
    prompt = f"""
You are a strict and fair academic evaluator.

Evaluate the following student's answer by comparing it to the model answer. Consider:
- Factual correctness
- Coverage of key points
- Relevance to the question
- Completeness

Instructions:
- Grade the student answer out of {max_marks}.
- Only return a numeric value (e.g., 7.5). Do NOT include any explanation or text.

Model Answer:
\"\"\"
{model_answer}
\"\"\"

Student Answer:
\"\"\"
{student_answer}
\"\"\"

Score:
"""
    try:
        response = model.generate_content(prompt)
        text = response.text.strip()

        # response =  ollamallm.invoke(prompt)

        # Debug: Show raw response from Gemini
        print("ollamas raw response:", text)

        # Look for the first valid number in the text
        score_match = re.search(r"\b\d+(\.\d+)?\b", text)
        if score_match:
            score = float(score_match.group())
            # Ensure score is within allowed range
            return max(0.0, min(score, max_marks))
        else:
            print("No valid score found in response.")
            return 0.0
    except Exception as e:
        print(f"LLM Grading Error: {e}")
        return 0.0
