/**
 * Grader module – Direct port of utils/grader.py
 * Provides three grading methods: Keywords, NoKeywords (similarity-only), and LLM.
 */
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);

// ---- Sentence Transformer (lazy-loaded) ----
let pipeline = null;
let embeddingPipeline = null;

/**
 * Lazy-load the @xenova/transformers pipeline for sentence embeddings.
 * Uses the same all-MiniLM-L6-v2 model as the Python SentenceTransformer.
 */
async function getEmbeddingPipeline() {
  if (!embeddingPipeline) {
    if (!pipeline) {
      const transformers = await import('@xenova/transformers');
      pipeline = transformers.pipeline;
    }
    console.log('Loading sentence-transformer model (first time may download ~80MB)...');
    embeddingPipeline = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
    console.log('Sentence-transformer model loaded.');
  }
  return embeddingPipeline;
}

/**
 * Compute cosine similarity between two vectors.
 */
function cosineSimilarity(a, b) {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Mean-pool token embeddings to produce a single sentence embedding vector.
 */
function meanPool(embeddings) {
  const numTokens = embeddings.length;
  const dim = embeddings[0].length;
  const result = new Array(dim).fill(0);
  for (let t = 0; t < numTokens; t++) {
    for (let d = 0; d < dim; d++) {
      result[d] += embeddings[t][d];
    }
  }
  for (let d = 0; d < dim; d++) {
    result[d] /= numTokens;
  }
  return result;
}

/**
 * Calculate cosine similarity between student answer and model answer.
 * Direct port of calculate_similarity() from grader.py
 */
async function calculateSimilarity(studentAnswer, modelAnswer) {
  const extractor = await getEmbeddingPipeline();

  const studentOutput = await extractor(studentAnswer, { pooling: 'mean', normalize: true });
  const modelOutput = await extractor(modelAnswer, { pooling: 'mean', normalize: true });

  // Extract the embedding vectors
  const studentEmbedding = Array.from(studentOutput.data);
  const modelEmbedding = Array.from(modelOutput.data);

  return cosineSimilarity(studentEmbedding, modelEmbedding);
}

/**
 * Calculate keyword match score.
 * Direct port of calculate_keyword_score() from grader.py
 */
function calculateKeywordScore(studentAnswer, keywords) {
  const keywordList = keywords
    .split(',')
    .map(k => k.trim().toLowerCase())
    .filter(k => k.length > 0);

  if (keywordList.length === 0) return 0;

  const lowerAnswer = studentAnswer.toLowerCase();
  const matched = keywordList.filter(k => lowerAnswer.includes(k)).length;
  return matched / keywordList.length;
}

/**
 * Grade with keywords: 80% similarity + 20% keyword score.
 * Direct port of GradeWithKeywords() from grader.py
 */
async function GradeWithKeywords(studentAnswer, modelAnswer, keywords) {
  const simScore = await calculateSimilarity(studentAnswer, modelAnswer);
  const keyScore = calculateKeywordScore(studentAnswer, keywords);
  return simScore * 8 + keyScore * 2;
}

/**
 * Grade without keywords: 100% similarity.
 * Direct port of GradewithNoKeywords() from grader.py
 */
async function GradewithNoKeywords(studentAnswer, modelAnswer) {
  const sim = await calculateSimilarity(studentAnswer, modelAnswer);
  return sim * 10;
}

/**
 * Grade using LLM (Gemini 2.0 Flash).
 * Direct port of GradeUsingLLM() from grader.py
 */
async function GradeUsingLLM(studentAnswer, modelAnswer, maxMarks = 10) {
  const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

  const prompt = `
You are a strict and fair academic evaluator.

Evaluate the following student's answer by comparing it to the model answer. Consider:
- Factual correctness
- Coverage of key points
- Relevance to the question
- Completeness

Instructions:
- Grade the student answer out of ${maxMarks}.
- Only return a numeric value (e.g., 7.5). Do NOT include any explanation or text.

Model Answer:
"""
${modelAnswer}
"""

Student Answer:
"""
${studentAnswer}
"""

Score:
`;

  try {
    const response = await model.generateContent(prompt);
    const text = response.response.text().trim();

    // Debug: Show raw response from Gemini
    console.log("Gemini raw response:", text);

    // Look for the first valid number in the text
    const scoreMatch = text.match(/\b\d+(\.\d+)?\b/);
    if (scoreMatch) {
      let score = parseFloat(scoreMatch[0]);
      // Ensure score is within allowed range
      return Math.max(0.0, Math.min(score, maxMarks));
    } else {
      console.log("No valid score found in response.");
      return 0.0;
    }
  } catch (e) {
    console.error(`LLM Grading Error: ${e}`);
    return 0.0;
  }
}

module.exports = {
  calculateSimilarity,
  calculateKeywordScore,
  GradeWithKeywords,
  GradewithNoKeywords,
  GradeUsingLLM,
};
