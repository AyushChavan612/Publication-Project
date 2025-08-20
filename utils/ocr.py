import google.generativeai as genai
import PIL.Image
import io
from pdf2image import convert_from_bytes
from utils.helper import check_file_extension

import os
from dotenv import load_dotenv
import os

load_dotenv()
genai.configure(api_key=os.getenv('GOOGLE_API_KEY'))



def OCR_Gemini_Model(file, filename=None, edit=False):
    model = genai.GenerativeModel(model_name="gemini-1.5-flash")
    
    filetype = check_file_extension(filename) if filename else "unknown"
    
    extracted_texts = []
    edit_text = "edit words written incorrectly" if edit else "do not edit any word"

    if filetype == "PDF":
        pages = convert_from_bytes(file.read())
        for i, image in enumerate(pages):
            response = model.generate_content([
                f"Extract all the readable text from this page image and {edit_text}.",
                image
            ])
            extracted_texts.append(response.text.strip())
    else:
        image = PIL.Image.open(file)
        response = model.generate_content([
            f"Extract all the readable text from this page image and {edit_text}.",
            image
        ])
        extracted_texts.append(response.text.strip())

    return extracted_texts
