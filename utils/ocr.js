/**
 * OCR module – Direct port of utils/ocr.py
 * Uses Google Generative AI (Gemini 1.5 Flash) to extract text from images/PDFs.
 */
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { checkFileExtension } = require('./helpers');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);

require('dotenv').config();

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);

/**
 * Convert a PDF buffer to an array of PNG image buffers using pdftoppm (poppler-utils).
 */
async function pdfToImages(pdfBuffer) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-'));
  const pdfPath = path.join(tmpDir, 'input.pdf');
  fs.writeFileSync(pdfPath, pdfBuffer);

  const outputPrefix = path.join(tmpDir, 'page');
  await execAsync(`pdftoppm -png "${pdfPath}" "${outputPrefix}"`);

  // Read all generated page-*.png files in order
  const files = fs.readdirSync(tmpDir)
    .filter(f => f.startsWith('page-') && f.endsWith('.png'))
    .sort();

  const imageBuffers = files.map(f => fs.readFileSync(path.join(tmpDir, f)));

  // Cleanup temp dir
  fs.rmSync(tmpDir, { recursive: true, force: true });

  return imageBuffers;
}

/**
 * Extract text from an image/PDF file using Gemini 1.5 Flash.
 * Direct port of OCR_Gemini_Model from ocr.py
 *
 * @param {Buffer} fileBuffer - The file content as a Buffer
 * @param {string} [filename] - Original filename (used to detect PDF vs image)
 * @param {boolean} [edit=false] - Whether to apply OCR correction
 * @returns {Promise<string[]>} Array of extracted text strings (one per page)
 */
async function OCR_Gemini_Model(fileBuffer, filename = null, edit = false) {
  const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

  const filetype = filename ? checkFileExtension(filename) : 'unknown';
  const extractedTexts = [];
  const editText = edit
    ? 'edit words written incorrectly'
    : 'do not edit any word';

  if (filetype === 'PDF') {
    // Convert PDF to images, then process each page
    const pageImages = await pdfToImages(fileBuffer);

    for (let i = 0; i < pageImages.length; i++) {
      const base64Data = pageImages[i].toString('base64');
      const imagePart = {
        inlineData: {
          data: base64Data,
          mimeType: 'image/png',
        },
      };

      const response = await model.generateContent([
        `Extract all the readable text from this page image and ${editText}.`,
        imagePart,
      ]);
      const text = response.response.text().trim();
      extractedTexts.push(text);
    }
  } else {
    // Single image file
    // Convert to PNG buffer via sharp for consistency
    const pngBuffer = await sharp(fileBuffer).png().toBuffer();
    const base64Data = pngBuffer.toString('base64');
    const imagePart = {
      inlineData: {
        data: base64Data,
        mimeType: 'image/png',
      },
    };

    const response = await model.generateContent([
      `Extract all the readable text from this page image and ${editText}.`,
      imagePart,
    ]);
    const text = response.response.text().trim();
    extractedTexts.push(text);
  }

  return extractedTexts;
}

module.exports = { OCR_Gemini_Model };
