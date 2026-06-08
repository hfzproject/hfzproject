
import { GoogleGenAI, Type } from "@google/genai";
import { DetectionResult } from "../types";

// Always use process.env.API_KEY directly for initialization as per guidelines.
// The SDK client is initialized with a named parameter.
const getAI = () => new GoogleGenAI({ apiKey: process.env.API_KEY });

// Helper for delay
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Helper for retry logic with exponential backoff
async function retryWithBackoff<T>(
  fn: () => Promise<T>, 
  retries = 5, 
  initialDelay = 2000
): Promise<T> {
  try {
    return await fn();
  } catch (error: any) {
    const isQuotaError = 
      error?.status === 429 || 
      error?.code === 429 || 
      error?.message?.includes('429') || 
      error?.message?.includes('quota') ||
      error?.message?.includes('RESOURCE_EXHAUSTED');

    if (retries > 0 && isQuotaError) {
      console.warn(`Quota exceeded (429). Retrying in ${initialDelay}ms...`);
      await wait(initialDelay);
      return retryWithBackoff(fn, retries - 1, initialDelay * 2);
    }
    throw error;
  }
}

// Helper to parse JSON that might be wrapped in Markdown code blocks
const parseJSON = (text: string | undefined) => {
  if (!text) return [];
  try {
    // Remove ```json ... ``` or ``` ... ``` wrappers
    const cleaned = text.replace(/```(?:json)?\s*([\s\S]*?)\s*```/g, '$1').trim();
    return JSON.parse(cleaned);
  } catch (e) {
    console.error("Failed to parse JSON:", text);
    return [];
  }
};

/**
 * Detects all JAPANESE TEXT BLOCKS in a manga page using Gemini 3 Flash.
 * Optimized for speed while maintaining high accuracy for text regions.
 */
export const detectBubbles = async (imageBase64: string, dimensions: {width: number, height: number}): Promise<DetectionResult[]> => {
  const run = async () => {
    const ai = getAI();
    const cleanBase64 = imageBase64.replace(/^data:image\/(png|jpeg|jpg|webp);base64,/, '');

    // Using gemini-3-flash-preview as per user request
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview', 
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/png',
              data: cleanBase64
            }
          },
          { text: `
            Task: PIXEL-PERFECT Japanese Manga Text Detection.
            Image size: ${dimensions.width}x${dimensions.height} pixels.
            Objective: Detect the tightest possible bounding box for every Japanese text block.

            CRITICAL PRECISION RULES:

            1. ZERO-PADDING BOUNDING BOXES (MOST IMPORTANT):
               - Each box MUST hug the text with absolutely NO empty space.
               - Top edge: Flush with the topmost pixel of the first character.
               - Bottom edge: Flush with the bottommost pixel of the last character.
               - Left edge: Flush with the leftmost pixel of the leftmost column.
               - Right edge: Flush with the rightmost pixel of the rightmost column.
               - Think of it as shrink-wrapping the text — the box border must TOUCH the character strokes at every side.
               - Common mistake: leaving a margin/gap between text and box edge. Do NOT do this.

            2. COLUMN GROUPING (The "Visual Gap" Rule):
               - Japanese manga text is vertical. Analyze whitespace between columns carefully.
               - NARROW gap (standard line spacing) → GROUP into ONE box.
               - WIDE gap (>= width of one character) → SPLIT into SEPARATE boxes.
               - Example: [Col](small gap)[Col] → ONE BOX. [Col](WIDE GAP)[Col] → TWO BOXES.

            3. VISUAL LAYOUT PRIORITY:
               - If columns are spaced far apart for visual effect, detect as separate boxes even if same sentence.

            4. IGNORE: Page numbers, tiny isolated SFX, non-dialogue elements.

            Return a JSON array with normalized coordinates (0–1000 scale): x (left), y (top), width, height.
            Precision matters: use decimal values (e.g. 142.5) when needed for sub-unit accuracy.
          ` }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              width: { type: Type.NUMBER },
              height: { type: Type.NUMBER },
              shape: { type: Type.STRING, enum: ["rectangle"], description: "Always rectangle" }
            },
            required: ["x", "y", "width", "height"]
          }
        }
      }
    });

    // Parse with robustness for Markdown
    const results = parseJSON(response.text);
    
    return results.map((r: any) => {
      return {
        x: (r.x / 1000) * dimensions.width,
        y: (r.y / 1000) * dimensions.height,
        width: (r.width / 1000) * dimensions.width,
        height: (r.height / 1000) * dimensions.height,
        shape: 'rectangle' 
      };
    });
  };

  try {
    return await retryWithBackoff(run);
  } catch (error) {
    console.error("Detection error:", error);
    throw error;
  }
};

/**
 * Performs inpainting to "clean" the bubble by removing Japanese text.
 * Uses gemini-2.5-flash-image which is the standard for general editing.
 */
export const cleanBubbleImage = async (imageBase64: string): Promise<string | null> => {
  const run = async () => {
    const ai = getAI();
    const cleanBase64 = imageBase64.replace(/^data:image\/(png|jpeg|jpg|webp);base64,/, '');

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/png',
              data: cleanBase64
            }
          },
          { text: `
            Role: Precision Manga Cleaner.
            Task: Erase ONLY the Japanese text characters from this image crop.
            
            STRICT RULES:
            1. REMOVE TEXT ONLY: Erase the Japanese characters (Kanji, Kana) completely.
            2. PRESERVE BACKGROUND: 
               - If the background is WHITE (standard speech bubble), fill the erased area with PURE WHITE.
               - If the background has a pattern/screen tone, inpaint seamlessly to match.
            3. PROHIBITED ACTIONS:
               - DO NOT draw any NEW boxes, black rectangles, or outlines.
               - DO NOT redraw the speech bubble border.
               - DO NOT change the image dimensions.
            4. GOAL: The result should look like the original blank bubble, ready for translation.
          ` }
        ]
      },
    });

    // Iterate through candidates and parts to find the generated image part.
    if (response.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData) {
          const base64EncodeString: string = part.inlineData.data;
          return `data:image/png;base64,${base64EncodeString}`;
        }
      }
    }
    return null;
  };

  try {
    return await retryWithBackoff(run);
  } catch (error) {
    console.error("Cleaning error:", error);
    return null;
  }
};

/**
 * Translates a single speech bubble image.
 */
export const translateBubble = async (imageBase64: string): Promise<{ text: string, color: string }> => {
  const results = await batchTranslateBubbles([{ id: 'single', imageBase64 }]);
  if (!results || results.length === 0) {
    throw new Error("Translation failed");
  }
  return { text: results[0].text, color: results[0].color };
};

/**
 * Translates multiple bubbles in a batch to optimize API calls.
 */
export const batchTranslateBubbles = async (
  bubbles: { id: string, imageBase64: string }[]
): Promise<{ id: string, text: string, color: string }[]> => {
  if (bubbles.length === 0) return [];
  
  const run = async () => {
    const ai = getAI();
    const parts: any[] = [];
    
    bubbles.forEach((b, index) => {
      parts.push({ text: `Bubble #${index + 1}:` });
      parts.push({ 
        inlineData: { 
          mimeType: 'image/png', 
          data: b.imageBase64.replace(/^data:image\/(png|jpeg|jpg|webp);base64,/, '') 
        } 
      });
    });

    const prompt = `
      Role: Act as a professional Manga Typesetter and Translator that blend with original bubble.
      Task: Translate the Japanese text in each bubble to natural, expressive Indonesian (Bahasa Indonesia).
      Style: Casual, punchy, and flowing. Match the tone of a manga.
      
      IMPORTANT:
      - Translate the text within the context of a manga.
      - Keep it brief to fit into the original text area.
      - If the Japanese text is vertical, convert it to horizontal reading flow for the translation.
      - Note: Some bubbles may be individual columns (fragments) of a larger sentence. Translate them as they appear, or if incomplete, provide the best context-aware fragment translation.
      
      For each bubble, ALSO identify the dominant HEX color of the bubble's background (usually white #FFFFFF).
      Return as JSON array: [{"text": "...", "color": "#HEX"}]
    `;

    parts.push({ text: prompt });

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: { parts },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              text: { type: Type.STRING },
              color: { type: Type.STRING }
            },
            required: ["text", "color"]
          }
        }
      }
    });

    // Parse with robustness for Markdown
    const results = parseJSON(response.text);
    
    return bubbles.map((b, i) => ({
      id: b.id,
      text: results[i]?.text || "...",
      color: results[i]?.color || "#ffffff"
    }));
  };

  try {
    return await retryWithBackoff(run);
  } catch (error) {
    console.error("Batch translation error:", error);
    throw error;
  }
};
