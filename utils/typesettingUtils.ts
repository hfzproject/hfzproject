
import { Bubble } from "../types";

// Cache for loaded cleaned images to avoid flickering and heavy CPU usage
const imageCache = new Map<string, HTMLImageElement>();

export const preloadImage = (src: string): Promise<void> => {
  return new Promise((resolve) => {
    if (imageCache.has(src)) {
      resolve();
      return;
    }
    const img = new Image();
    img.onload = () => {
      imageCache.set(src, img);
      resolve();
    };
    img.onerror = () => {
      // If error, we just resolve so process continues (will use fallback)
      resolve();
    };
    img.src = src;
  });
};

export const wrapText = (context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] => {
  const words = text.split(' ');
  const lines: string[] = [];
  let currentLine = words[0] || "";

  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    const width = context.measureText(currentLine + " " + word).width;
    
    if (width < maxWidth) {
      currentLine += " " + word;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
};

export const renderBubble = (
  ctx: CanvasRenderingContext2D, 
  bubble: Bubble, 
  scale: number,
  isSelected: boolean = false
) => {
  const { x, y, width, height, translatedText, status, shape, background, backgroundColor, cleanedImage, fontSize } = bubble;

  ctx.save();
  
  // 1. Draw background
  if (background !== 'transparent') {
    if (background === 'solid' && cleanedImage) {
      // Use inpainted "Cleaned" image to preserve original background detail
      let img = imageCache.get(cleanedImage);
      if (!img) {
        img = new Image();
        img.src = cleanedImage;
        img.onload = () => {
          imageCache.set(cleanedImage, img!);
        };
      }
      
      if (img.complete) {
        ctx.drawImage(img, x, y, width, height);
      } else {
        // Fallback to solid color while loading
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(x, y, width, height);
      }
    } else {
      // Standard white or solid color fill
      ctx.fillStyle = background === 'solid' ? backgroundColor : "#FFFFFF";
      ctx.beginPath();
      if (shape === 'ellipse') {
        ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
      } else {
        // Normal rectangle (sharp edges) as requested
        ctx.rect(x, y, width, height);
      }
      ctx.fill();
    }
  }

  // Selection visual
  if (isSelected) {
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 2 / scale;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    if (shape === 'ellipse') {
      ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
    } else {
      ctx.rect(x, y, width, height);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    
    // Resize handles
    const hs = 8 / scale;
    ctx.fillStyle = "#3b82f6";
    ctx.fillRect(x - hs/2, y - hs/2, hs, hs);
    ctx.fillRect(x + width - hs/2, y - hs/2, hs, hs);
    ctx.fillRect(x - hs/2, y + height - hs/2, hs, hs);
    ctx.fillRect(x + width - hs/2, y + height - hs/2, hs, hs);
  }

  // 2. Render Text Content
  if (status === 'translating') {
    ctx.fillStyle = (background === 'transparent') ? "#3b82f6" : "#000000";
    ctx.font = `${14/scale}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("...", x + width / 2, y + height / 2);
  } else if (status === 'error') {
    ctx.fillStyle = "#ef4444";
    ctx.font = `bold ${16/scale}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("!", x + width / 2, y + height / 2);
  } else if (translatedText) {
    // Add text halo for readability on complex backgrounds (Cleaned mode or Transparent)
    if (background !== 'white') {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.9)"; // Stronger halo
        ctx.lineWidth = 4 / scale;
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
    }

    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    
    // Dynamic sizing logic
    const paddingX = width * 0.1; // Reduced padding for tighter blocks
    const paddingY = height * 0.1;
    const availWidth = width - paddingX;
    
    // Use manual fontSize if provided, otherwise auto-calculate
    let baseFontSize = fontSize || Math.max(12, Math.min(36, width / 5));
    ctx.font = `bold ${baseFontSize}px 'Comic Neue', 'Comic Sans MS', sans-serif`;

    let lines = wrapText(ctx, translatedText, availWidth);
    let lineHeight = baseFontSize * 1.15;
    
    // Only auto-shrink if we are NOT using a manual fontSize
    if (!fontSize) {
        while (lines.length * lineHeight > (height - paddingY) && baseFontSize > 8) {
            baseFontSize -= 1;
            ctx.font = `bold ${baseFontSize}px 'Comic Neue', 'Comic Sans MS', sans-serif`;
            lineHeight = baseFontSize * 1.15;
            lines = wrapText(ctx, translatedText, availWidth);
        }
    }

    const totalHeight = lines.length * lineHeight;
    let startY = y + (height / 2) - (totalHeight / 2) + (lineHeight * 0.5); // Center vertically

    lines.forEach((line) => {
      // Draw stroke first
      if (background !== 'white') {
        ctx.strokeText(line, x + width / 2, startY);
      }
      // Draw text
      ctx.fillText(line, x + width / 2, startY);
      startY += lineHeight;
    });
  }

  ctx.restore();
};
