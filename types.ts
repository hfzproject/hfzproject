export interface Bubble {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  translatedText: string;
  originalText?: string;
  status: 'idle' | 'translating' | 'done' | 'error';
  shape: 'rectangle' | 'ellipse';
  background: 'white' | 'transparent' | 'solid';
  backgroundColor: string;
  cleanedImage?: string; // Base64 of the bubble without Japanese text
  fontSize?: number; // Manual override for font size
  error?: string;
}

export interface Dimensions {
  width: number;
  height: number;
}

export interface DetectionResult {
  x: number;
  y: number;
  width: number;
  height: number;
  shape: 'rectangle' | 'ellipse';
}