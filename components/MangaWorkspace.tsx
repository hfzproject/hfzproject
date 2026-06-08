
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Upload, Type, Eraser, Download, MousePointer2, Undo, Circle, Square, ZoomIn, ZoomOut, Maximize, RotateCcw, Trash2, RefreshCw, AlertCircle, Layers, Settings, X, Scan, Play, Sparkles, Eye, EyeOff, Palette, Scissors, ChevronLeft, ChevronRight, ChevronDown, Zap, FileDigit, Hash, ArrowLeftRight } from 'lucide-react';
import { Bubble, Dimensions, DetectionResult } from '../types';
import { translateBubble, detectBubbles, batchTranslateBubbles, cleanBubbleImage } from '../services/geminiService';
import { renderBubble, preloadImage } from '../utils/typesettingUtils';

type InteractionMode = 'none' | 'drawing' | 'moving' | 'resizing';
type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

interface Page {
  id: string;
  image: HTMLImageElement;
  bubbles: Bubble[];
}

interface ToolButtonProps {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}

const ToolButton: React.FC<ToolButtonProps> = ({ active, onClick, icon, label }) => (
  <button
    onClick={onClick}
    className={`p-3 rounded-xl transition-all group relative flex items-center justify-center ${
      active 
        ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/25' 
        : 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
    }`}
    title={label}
  >
    {icon}
    <span className="absolute left-14 bg-neutral-900 text-white text-xs px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none border border-neutral-800 z-50">
      {label}
    </span>
  </button>
);

// Helper to limit concurrent async operations
const processWithConcurrency = async <T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  concurrency: number
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  const queue = items.map((item, index) => ({ item, index }));
  
  const worker = async () => {
    while (queue.length > 0) {
      const { item, index } = queue.shift()!;
      try {
        results[index] = await fn(item);
      } catch (e) {
        console.error(`Error processing item ${index}`, e);
        // We let it be undefined in results if it fails
      }
    }
  };

  await Promise.all(Array(Math.min(items.length, concurrency)).fill(null).map(() => worker()));
  return results;
};

export const MangaWorkspace: React.FC = () => {
  // --- State for Multi-Page ---
  const [pages, setPages] = useState<Page[]>([]);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  
  // --- Export Settings State ---
  const [showExportSettings, setShowExportSettings] = useState(false);
  const [exportPrefix, setExportPrefix] = useState("page-");
  const [exportStartNumber, setExportStartNumber] = useState(1);
  
  // Derived state for current view
  const currentPage = pages[currentPageIndex];
  const image = currentPage?.image || null;
  const bubbles = currentPage?.bubbles || [];

  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [collapsedBubbleIds, setCollapsedBubbleIds] = useState<Set<string>>(new Set());
  
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('none');
  const [isProcessing, setIsProcessing] = useState(false); // General processing flag
  const [startPos, setStartPos] = useState<{ x: number; y: number } | null>(null);
  const [currentRect, setCurrentRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [tool, setTool] = useState<'select' | 'rectangle' | 'ellipse'>('rectangle');
  
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [resizeHandle, setResizeHandle] = useState<ResizeHandle | null>(null);

  const [zoom, setZoom] = useState(1);
  // Track zoom mode to maintain consistency across pages
  const [zoomMode, setZoomMode] = useState<'manual' | 'fit-screen' | 'fit-width'>('fit-screen');
  const [showCleanMenu, setShowCleanMenu] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Helper to update bubbles for the *current* page
  const setBubbles = useCallback((action: React.SetStateAction<Bubble[]>) => {
    setPages(prev => {
      const newPages = [...prev];
      if (!newPages[currentPageIndex]) return prev;

      const currentBubbles = newPages[currentPageIndex].bubbles;
      const nextBubbles = typeof action === 'function' 
        ? (action as (prev: Bubble[]) => Bubble[])(currentBubbles)
        : action;
      
      newPages[currentPageIndex] = {
        ...newPages[currentPageIndex],
        bubbles: nextBubbles
      };
      return newPages;
    });
  }, [currentPageIndex]);

  // Helper to get crop from ANY image element (needed for batch processing background pages)
  const getCropFromImage = (img: HTMLImageElement, rect: { x: number, y: number, w: number, h: number }): string | null => {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = Math.max(1, rect.w);
    tempCanvas.height = Math.max(1, rect.h);
    const ctx = tempCanvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    return tempCanvas.toDataURL('image/png');
  };

  const getCropAsBase64 = (rect: { x: number, y: number, w: number, h: number }): string | null => {
    if (!image) return null;
    return getCropFromImage(image, rect);
  };

  // --- Upload Handlers ---
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      
      const promises: Promise<Page>[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            promises.push(loadFile(file));
          }
        }
      }
      
      if (promises.length > 0) {
        Promise.all(promises).then(newPages => {
          setPages(prev => {
            const combined = [...prev, ...newPages].slice(0, 10);
            if (prev.length === 0) setTimeout(() => setCurrentPageIndex(0), 0);
            return combined;
          });
        });
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, []);

  const loadFile = (file: File): Promise<Page> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          resolve({
            id: Math.random().toString(36).substr(2, 9),
            image: img,
            bubbles: []
          });
        };
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    // Limit to 10 as per requirement
    const filesToProcess = files.slice(0, 10);
    const promises = filesToProcess.map(loadFile);

    Promise.all(promises).then(newPages => {
      setPages(prev => {
        // Append and cap at 10 total
        const updated = [...prev, ...newPages].slice(0, 10);
        if (prev.length === 0) setTimeout(() => setCurrentPageIndex(0), 0);
        return updated;
      });
      // Reset to Fit Screen for new uploads
      setZoomMode('fit-screen');
    });
  };

  const handleExportAll = async () => {
    if (pages.length === 0) return;
    setIsProcessing(true);
    setShowExportSettings(false); // Close modal

    try {
        for (let i = 0; i < pages.length; i++) {
            const page = pages[i];
            
            // Preload any needed "clean" images for this page
            const cleaningPromises = page.bubbles
                .filter(b => b.cleanedImage && b.background === 'solid')
                .map(b => preloadImage(b.cleanedImage!));
            
            await Promise.all(cleaningPromises);

            const canvas = document.createElement('canvas');
            canvas.width = page.image.naturalWidth;
            canvas.height = page.image.naturalHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.drawImage(page.image, 0, 0);
                page.bubbles.forEach(b => renderBubble(ctx, b, 1, false));
                
                const link = document.createElement('a');
                // Use user settings for filename
                const currentNumber = exportStartNumber + i;
                const fileNum = currentNumber.toString().padStart(2, '0');
                
                link.download = `${exportPrefix}${fileNum}.png`;
                link.href = canvas.toDataURL('image/png');
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            }
            // Small delay to prevent browser blocking sequential downloads
            await new Promise(r => setTimeout(r, 800));
        }
        // Auto increment for next batch
        setExportStartNumber(prev => prev + pages.length);
    } catch (e) {
        console.error(e);
        alert("Export failed.");
    } finally {
        setIsProcessing(false);
    }
  };

  // --- Zoom Logic ---
  
  // 1. Fit to Screen (Contain)
  const fitToScreen = useCallback(() => {
    setZoomMode('fit-screen');
    if (!image || !containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    
    // Account for p-12 (48px) padding on all sides. 48*2 = 96px.
    const padding = 96;
    
    const scaleX = (clientWidth - padding) / image.naturalWidth;
    const scaleY = (clientHeight - padding) / image.naturalHeight;
    
    // Fit strictly within view (Contain)
    setZoom(Math.min(scaleX, scaleY)); 
  }, [image]);

  // 2. Fit to Width (Max Layer Scale)
  const fitToWidth = useCallback(() => {
    setZoomMode('fit-width');
    if (!image || !containerRef.current) return;
    const { clientWidth } = containerRef.current;
    
    // Account for padding
    const padding = 96;
    
    // Scale to match width exactly (prevents horizontal scroll if image is wider than container)
    // If image is narrower, it zooms in to fill width.
    const scale = (clientWidth - padding) / image.naturalWidth;
    setZoom(scale);
  }, [image]);

  // Handle Manual Zoom
  const handleZoom = (delta: number) => {
      setZoomMode('manual');
      setZoom(z => Math.max(0.1, Math.min(5, z + delta)));
  };

  // Re-apply zoom mode when image/page changes
  useEffect(() => {
    if (!image || !containerRef.current) return;

    if (zoomMode === 'fit-screen') {
        const { clientWidth, clientHeight } = containerRef.current;
        const padding = 96;
        const scaleX = (clientWidth - padding) / image.naturalWidth;
        const scaleY = (clientHeight - padding) / image.naturalHeight;
        setZoom(Math.min(scaleX, scaleY)); 
    } else if (zoomMode === 'fit-width') {
        const { clientWidth } = containerRef.current;
        const padding = 96;
        const scale = (clientWidth - padding) / image.naturalWidth;
        setZoom(scale);
    }
    // If 'manual', do NOT change zoom, preserving consistency.
  }, [image, zoomMode]); // Trigger when page changes (image changes)

  // Reset scroll position on page navigation
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
  }, [currentPageIndex]);

  // --- Auto-Scroll Effect for Selection ---
  useEffect(() => {
    if (selectedBubbleId) {
      const element = document.getElementById(`layer-item-${selectedBubbleId}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [selectedBubbleId]);


  // --- AI Operations ---
  
  // 1. Single Page Auto Detect (UPDATED: Tight Text Blocks)
  const handleAutoDetect = async () => {
    if (!image || isProcessing) return;
    setIsProcessing(true);
    try {
      const detections = await detectBubbles(image.src, { width: image.naturalWidth, height: image.naturalHeight });
      
      // Removed padding to ensure strict fit as requested
      const PADDING = 0; 

      const newBubbles: Bubble[] = detections.map((d, i) => ({
        id: `auto-${Date.now()}-${i}`,
        x: Math.max(0, d.x - PADDING),
        y: Math.max(0, d.y - PADDING),
        width: d.width + (PADDING * 2),
        height: d.height + (PADDING * 2),
        translatedText: '',
        status: 'idle',
        shape: 'rectangle', // Text blocks are rectangular
        background: 'white', 
        backgroundColor: '#ffffff'
      }));
      setBubbles(prev => [...prev, ...newBubbles]);
    } catch (err: any) {
      alert("Auto detection failed. Check your API configuration.");
    } finally {
      setIsProcessing(false);
    }
  };

  // 2. Single Page Translate All (OPTIMIZED: Text Only)
  const handleTranslateAll = async () => {
    if (isProcessing) return;
    const pendingBubbles = bubbles.filter(b => b.status === 'idle' || b.status === 'error');
    if (pendingBubbles.length === 0) return;

    setIsProcessing(true);
    setBubbles(prev => prev.map(b => 
      (b.status === 'idle' || b.status === 'error') ? { ...b, status: 'translating', error: undefined } : b
    ));

    try {
      const crops = pendingBubbles.map(b => ({
        id: b.id,
        imageBase64: getCropAsBase64({ x: b.x, y: b.y, w: b.width, h: b.height }) || ""
      })).filter(c => c.imageBase64 !== "");

      // Execute ONLY translation. Defer cleaning to on-demand.
      const translateResults = await batchTranslateBubbles(crops);
      
      setBubbles(prev => {
        const newBubbles = [...prev];
        translateResults.forEach(res => {
          const idx = newBubbles.findIndex(nb => nb.id === res.id);
          if (idx !== -1) {
            newBubbles[idx] = { 
              ...newBubbles[idx], 
              translatedText: res.text, 
              backgroundColor: res.color,
              background: 'white', // Enforce white default
              status: 'done' 
            };
          }
        });
        return newBubbles;
      });
    } catch (err: any) {
      setBubbles(prev => prev.map(b => 
        b.status === 'translating' ? { ...b, status: 'error', error: "Batch failed" } : b
      ));
    } finally {
      setIsProcessing(false);
    }
  };

  // 2.5 Handle Smart Clean Page (New Feature)
  const handleSmartCleanPage = async () => {
    if (isProcessing || !image || bubbles.length === 0) return;
    
    // Warn user if too many bubbles, as this consumes tokens
    if (bubbles.length > 8) {
       // Optional: Add a toast or confirmation. For now we proceed.
    }

    setIsProcessing(true);

    try {
      // 1. Identify bubbles to clean
      const bubblesToClean = bubbles.map(b => ({
          id: b.id,
          rect: { x: b.x, y: b.y, w: b.width, h: b.height },
          existingImage: b.cleanedImage
      }));

      // 2. Process in parallel (limited concurrency)
      await processWithConcurrency(
        bubblesToClean,
        async (item: { id: string; rect: { x: number; y: number; w: number; h: number }; existingImage?: string }) => {
            // If already has cleaned image, just switch mode to solid
            if (item.existingImage) {
                 setBubbles(prev => prev.map(b => 
                    b.id === item.id ? { ...b, background: 'solid' } : b
                ));
                return;
            }

            const crop = getCropAsBase64(item.rect);
            if (!crop) return;

            const cleaned = await cleanBubbleImage(crop);
            if (cleaned) {
                // Preload to avoid flicker
                await preloadImage(cleaned);
                
                // Update state: Set cleaned image AND switch to solid mode
                setBubbles(prev => prev.map(b => 
                    b.id === item.id ? { ...b, cleanedImage: cleaned, background: 'solid' } : b
                ));
            }
        },
        3 // Concurrency of 3 for image generation
      );

    } catch (e) {
      console.error("Smart Clean Page Failed", e);
    } finally {
      setIsProcessing(false);
    }
  };

  const processPage = async (pageIndex: number) => {
      const page = pages[pageIndex];
      if (!page) return;

      let currentBubbles = page.bubbles;

      // 1. Detection (Updated for Tight Blocks)
      if (currentBubbles.length === 0) {
           try {
               const detections = await detectBubbles(page.image.src, {width: page.image.naturalWidth, height: page.image.naturalHeight});
               const PADDING = 0; // Removed padding
               const newBubbles = detections.map((d, idx) => ({
                 id: `auto-${pageIndex}-${Date.now()}-${idx}`,
                 x: Math.max(0, d.x - PADDING), 
                 y: Math.max(0, d.y - PADDING), 
                 width: d.width + (PADDING * 2), 
                 height: d.height + (PADDING * 2),
                 translatedText: '', status: 'idle', shape: 'rectangle',
                 background: 'white', backgroundColor: '#ffffff'
               } as Bubble));
               
               currentBubbles = newBubbles;
               
               setPages(prev => {
                   const copy = [...prev];
                   if (copy[pageIndex]) {
                       copy[pageIndex] = { ...copy[pageIndex], bubbles: newBubbles };
                   }
                   return copy;
               });
           } catch (e) {
               console.error(`Detection failed for page ${pageIndex}`, e);
               return; 
           }
      }

      // 2. Processing (Text Only)
      const bubblesToProcess = currentBubbles.filter(b => b.status === 'idle');
      if (bubblesToProcess.length === 0) return;

      // Mark as translating
      setPages(prev => {
          const copy = [...prev];
          if (copy[pageIndex]) {
              copy[pageIndex] = { ...copy[pageIndex], bubbles: copy[pageIndex].bubbles.map(b => 
                  b.status === 'idle' ? {...b, status: 'translating'} : b
              ) };
          }
          return copy;
      });

      const crops = bubblesToProcess.map(b => ({
          id: b.id,
          imageBase64: getCropFromImage(page.image, {x: b.x, y: b.y, w: b.width, h: b.height}) || ""
      })).filter(c => c.imageBase64 !== "");

      try {
          // Only Translate
          const translateResults = await batchTranslateBubbles(crops);
          
          setPages(prev => {
              const copy = [...prev];
              if (copy[pageIndex]) {
                  const newBubbles = copy[pageIndex].bubbles.map(b => {
                      const t = translateResults.find(r => r.id === b.id);
                      if (t) {
                          return {
                              ...b,
                              translatedText: t.text,
                              backgroundColor: t.color,
                              background: 'white' as const, // Default White
                              status: 'done' as const
                          };
                      }
                      return b;
                  });
                  copy[pageIndex] = { ...copy[pageIndex], bubbles: newBubbles };
              }
              return copy;
          });
      } catch (e) {
          console.error(`Processing failed for page ${pageIndex}`, e);
          setPages(prev => {
            const copy = [...prev];
            if (copy[pageIndex]) {
                copy[pageIndex] = { ...copy[pageIndex], bubbles: copy[pageIndex].bubbles.map(b => 
                    b.status === 'translating' ? {...b, status: 'error'} : b
                ) };
            }
            return copy;
          });
      }
  };

  // 3. Batch Process ALL Pages - Fully Parallel
  const handleBatchProcessAll = async () => {
    if (isProcessing || pages.length === 0) return;
    setIsProcessing(true);

    try {
      // Process ALL pages concurrently (limit 10)
      const allIndices = Array.from({ length: pages.length }, (_, i) => i);

      await processWithConcurrency(
        allIndices,
        async (index) => {
             await processPage(index);
        },
        10 // Concurrency limit: 10 (Matches upload limit)
      );
    } catch (e) {
        console.error("Batch processing error", e);
    } finally {
        setIsProcessing(false);
    }
  };

  // 4. Batch Smart Clean All Pages
  const handleBatchSmartCleanAll = async () => {
    if (isProcessing || pages.length === 0) return;
    setIsProcessing(true);

    try {
      // Create a list of tasks: (pageIndex)
      const pageIndices = pages.map((_, i) => i);

      await processWithConcurrency(
        pageIndices,
        async (pageIndex: number) => {
             const page = pages[pageIndex];
             // If bubbles don't exist, we can't clean.
             if (!page || page.bubbles.length === 0) return;

             const bubblesToClean = page.bubbles.map(b => ({
                 id: b.id,
                 rect: { x: b.x, y: b.y, w: b.width, h: b.height },
                 existing: b.cleanedImage
             }));

             // Process bubbles within this page
             await processWithConcurrency(
                 bubblesToClean,
                 async (item: { id: string; rect: { x: number; y: number; w: number; h: number }; existing?: string }) => {
                     // If already cleaned, just set to solid
                     if (item.existing) {
                         setPages(prev => {
                             const newPages = [...prev];
                             if (newPages[pageIndex]) {
                                 newPages[pageIndex] = { ...newPages[pageIndex], bubbles: newPages[pageIndex].bubbles.map(b =>
                                     b.id === item.id ? { ...b, background: 'solid' } : b
                                 ) };
                             }
                             return newPages;
                         });
                         return;
                     }

                     // Generate Crop
                     const crop = getCropFromImage(page.image, item.rect);
                     if (!crop) return;

                     // Call AI
                     const cleaned = await cleanBubbleImage(crop);
                     if (cleaned) {
                         await preloadImage(cleaned);
                         setPages(prev => {
                             const newPages = [...prev];
                             if (newPages[pageIndex]) {
                                 newPages[pageIndex] = { ...newPages[pageIndex], bubbles: newPages[pageIndex].bubbles.map(b =>
                                     b.id === item.id ? { ...b, cleanedImage: cleaned, background: 'solid' } : b
                                 ) };
                             }
                             return newPages;
                         });
                     }
                 },
                 3 // Concurrency of 3 bubbles at a time per page
             );
        },
        1 // Process 1 page at a time to prevent rate limits (Gemini Image gen is heavy)
      );

    } catch (e) {
        console.error("Batch Clean Error", e);
    } finally {
        setIsProcessing(false);
    }
  };


  // --- Interaction Handlers ---

  const getMousePos = (e: React.MouseEvent) => {
    if (!canvasRef.current) return { x: 0, y: 0 };
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = canvasRef.current.width / rect.width;
    const scaleY = canvasRef.current.height / rect.height;
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!image) return;
    const pos = getMousePos(e);
    setStartPos(pos);

    if (tool === 'select') {
      if (selectedBubbleId) {
        const bubble = bubbles.find(b => b.id === selectedBubbleId);
        if (bubble) {
          const hs = 10 / zoom;
          const { x, y, width: w, height: h } = bubble;
          const handles: { id: ResizeHandle; rect: any }[] = [
            { id: 'nw', rect: { x: x - hs, y: y - hs, w: hs * 2, h: hs * 2 } },
            { id: 'ne', rect: { x: x + w - hs, y: y - hs, w: hs * 2, h: hs * 2 } },
            { id: 'sw', rect: { x: x - hs, y: y + h - hs, w: hs * 2, h: hs * 2 } },
            { id: 'se', rect: { x: x + w - hs, y: y + h - hs, w: hs * 2, h: hs * 2 } },
          ];
          const handle = handles.find(h => pos.x >= h.rect.x && pos.x <= h.rect.x + h.rect.w && pos.y >= h.rect.y && pos.y <= h.rect.y + h.rect.h);
          if (handle) {
            setInteractionMode('resizing');
            setResizeHandle(handle.id);
            return;
          }
        }
      }

      const clickedBubble = bubbles.slice().reverse().find(b => 
        pos.x >= b.x && pos.x <= b.x + b.width && pos.y >= b.y && pos.y <= b.y + b.height
      );

      if (clickedBubble) {
        setSelectedBubbleId(clickedBubble.id);
        setInteractionMode('moving');
        setDragOffset({ x: pos.x - clickedBubble.x, y: pos.y - clickedBubble.y });
      } else {
        setSelectedBubbleId(null);
        setInteractionMode('none');
      }
    } else {
      setInteractionMode('drawing');
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const pos = getMousePos(e);
    if (interactionMode === 'drawing' && startPos) {
      setCurrentRect({
        x: Math.min(startPos.x, pos.x),
        y: Math.min(startPos.y, pos.y),
        w: Math.abs(pos.x - startPos.x),
        h: Math.abs(pos.y - startPos.y)
      });
    } else if (interactionMode === 'moving' && selectedBubbleId) {
      setBubbles(prev => prev.map(b => b.id === selectedBubbleId ? { ...b, x: pos.x - dragOffset.x, y: pos.y - dragOffset.y } : b));
    } else if (interactionMode === 'resizing' && selectedBubbleId && resizeHandle) {
      setBubbles(prev => prev.map(b => {
        if (b.id !== selectedBubbleId) return b;
        let { x, y, width: w, height: h } = b;
        if (resizeHandle === 'nw') { w = (x + w) - pos.x; h = (y + h) - pos.y; x = pos.x; y = pos.y; }
        else if (resizeHandle === 'ne') { w = pos.x - x; h = (y + h) - pos.y; y = pos.y; }
        else if (resizeHandle === 'sw') { w = (x + w) - pos.x; h = pos.y - y; x = pos.x; }
        else if (resizeHandle === 'se') { w = pos.x - x; h = pos.y - y; }
        return { ...b, x, y, width: Math.max(10, w), height: Math.max(10, h) };
      }));
    }
  };

  const handleMouseUp = () => {
    if (interactionMode === 'drawing' && currentRect && currentRect.w > 5) {
      const newId = Date.now().toString();
      const newBubble: Bubble = {
        id: newId,
        x: currentRect.x,
        y: currentRect.y,
        width: currentRect.w,
        height: currentRect.h,
        translatedText: '',
        status: 'translating',
        shape: tool === 'ellipse' ? 'ellipse' : 'rectangle',
        background: 'white', // Default to white
        backgroundColor: '#ffffff'
      };
      setBubbles(prev => [...prev, newBubble]);
      setSelectedBubbleId(newId);
      
      const crop = getCropAsBase64(currentRect);
      if (crop) {
          // Only Translate text, don't clean image
          translateBubble(crop).then((trans) => {
            setBubbles(prev => prev.map(b => b.id === newId ? { 
                ...b, 
                translatedText: trans.text, 
                backgroundColor: trans.color, 
                background: 'white',
                status: 'done' 
            } : b));
          }).catch(() => {
            setBubbles(prev => prev.map(b => b.id === newId ? { 
                ...b, 
                status: 'error', 
                error: 'Translation failed' 
            } : b));
          });
      } else {
          setBubbles(prev => prev.map(b => b.id === newId ? { 
              ...b, 
              status: 'error', 
              error: 'Failed to crop image' 
          } : b));
      }
    }
    setInteractionMode('none');
    setStartPos(null);
    setCurrentRect(null);
    setResizeHandle(null);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (tool !== 'select' || !image) return;
    
    const pos = getMousePos(e);
    // Find clicked bubble (reverse for z-order)
    const clickedBubble = bubbles.slice().reverse().find(b => 
      pos.x >= b.x && pos.x <= b.x + b.width && pos.y >= b.y && pos.y <= b.y + b.height
    );

    if (clickedBubble) {
      cycleBackground(clickedBubble.id);
    }
  };

  // Upgraded to handle on-demand cleaning
  const cycleBackground = async (id: string) => {
    let nextMode: 'white' | 'transparent' | 'solid' = 'white';
    
    // 1. Determine next mode
    const currentBubble = bubbles.find(b => b.id === id);
    if (!currentBubble) return;

    if (currentBubble.background === 'white') nextMode = 'transparent';
    else if (currentBubble.background === 'transparent') nextMode = 'solid';
    else if (currentBubble.background === 'solid') nextMode = 'white';

    // 2. Optimistic Update
    setBubbles(prev => prev.map(b => b.id === id ? { ...b, background: nextMode } : b));

    // 3. If entering Solid mode and missing cleaned image, trigger on-demand cleaning
    if (nextMode === 'solid' && !currentBubble.cleanedImage) {
        const crop = getCropAsBase64({ 
            x: currentBubble.x, 
            y: currentBubble.y, 
            w: currentBubble.width, 
            h: currentBubble.height 
        });

        if (crop) {
            try {
                // Show some indication or just let it pop in
                const cleaned = await cleanBubbleImage(crop);
                if (cleaned) {
                    setBubbles(prev => prev.map(b => b.id === id ? { ...b, cleanedImage: cleaned } : b));
                }
            } catch (e) {
                console.error("On-demand cleaning failed", e);
            }
        }
    }
  };

  const toggleCollapse = (id: string) => {
    setCollapsedBubbleIds(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
    });
  };

  // Helper for bulk toggle
  const setAllBackgrounds = (mode: 'white' | 'transparent' | 'solid') => {
      setBubbles(prev => prev.map(b => ({ ...b, background: mode })));
  };

  // --- Rendering ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);
    bubbles.forEach(bubble => renderBubble(ctx, bubble, zoom, bubble.id === selectedBubbleId));
    if (interactionMode === 'drawing' && currentRect) {
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 2 / zoom;
      ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
      if (tool === 'ellipse') {
        ctx.beginPath(); ctx.ellipse(currentRect.x + currentRect.w/2, currentRect.y + currentRect.h/2, currentRect.w/2, currentRect.h/2, 0, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillRect(currentRect.x, currentRect.y, currentRect.w, currentRect.h); ctx.strokeRect(currentRect.x, currentRect.y, currentRect.w, currentRect.h);
      }
    }
  }, [image, bubbles, interactionMode, currentRect, tool, zoom, selectedBubbleId]);

  return (
    <div className="flex flex-col h-screen bg-[#0d0d0d] text-neutral-200 overflow-hidden font-sans relative">
      
      {/* Settings Modal */}
      {showExportSettings && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm">
           <div className="bg-[#161616] border border-neutral-800 rounded-2xl shadow-2xl p-6 w-96 animate-in fade-in zoom-in duration-200">
               <div className="flex items-center justify-between mb-4">
                   <h3 className="text-lg font-bold text-white flex items-center gap-2">
                       <Settings size={20} className="text-indigo-500" /> Export Settings
                   </h3>
                   <button onClick={() => setShowExportSettings(false)} className="text-neutral-500 hover:text-white p-1 rounded-lg hover:bg-neutral-800"><X size={20}/></button>
               </div>
               
               <div className="space-y-4">
                   <div>
                       <label className="block text-xs font-bold text-neutral-500 uppercase mb-1 ml-1">Filename Prefix</label>
                       <div className="relative">
                           <FileDigit size={16} className="absolute left-3 top-3 text-neutral-500"/>
                           <input 
                               type="text" 
                               value={exportPrefix}
                               onChange={(e) => setExportPrefix(e.target.value)}
                               className="w-full bg-[#0d0d0d] border border-neutral-800 rounded-lg py-2.5 pl-10 pr-3 text-sm text-white focus:border-indigo-500 outline-none transition-colors"
                           />
                       </div>
                   </div>
                   
                   <div>
                       <label className="block text-xs font-bold text-neutral-500 uppercase mb-1 ml-1">Start Number</label>
                       <div className="relative">
                           <Hash size={16} className="absolute left-3 top-3 text-neutral-500"/>
                           <input 
                               type="number" 
                               min="1"
                               value={exportStartNumber}
                               onChange={(e) => setExportStartNumber(parseInt(e.target.value) || 1)}
                               className="w-full bg-[#0d0d0d] border border-neutral-800 rounded-lg py-2.5 pl-10 pr-3 text-sm text-white focus:border-indigo-500 outline-none transition-colors"
                           />
                       </div>
                   </div>

                   <div className="bg-neutral-900 rounded-lg p-3 border border-neutral-800 flex items-center justify-between">
                       <span className="text-xs text-neutral-500 font-medium">Preview:</span>
                       <span className="text-sm font-mono text-emerald-400">{exportPrefix}{(exportStartNumber).toString().padStart(2, '0')}.png</span>
                   </div>

                   <button 
                       onClick={handleExportAll} 
                       className="w-full py-2.5 mt-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold shadow-lg shadow-emerald-900/20 active:scale-95 transition-all flex items-center justify-center gap-2"
                   >
                       <Download size={18} /> Export Now
                   </button>
               </div>
           </div>
        </div>
      )}

      <header className="flex items-center justify-between px-6 py-3 bg-[#161616] border-b border-neutral-800 z-30 shadow-lg">
        <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <Sparkles size={18} className="text-white" />
            </div>
            <span className="text-xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-neutral-400">
              MangaType <span className="text-indigo-500">AI</span>
            </span>
        </div>
        <div className="flex items-center space-x-3">
            <button onClick={handleBatchProcessAll} disabled={pages.length === 0 || isProcessing} className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 disabled:opacity-50 disabled:grayscale rounded-lg font-bold text-white shadow-lg active:scale-95 transition-all">
                {isProcessing ? <RefreshCw size={18} className="animate-spin" /> : <Zap size={18} fill="currentColor" />}
                Process All (1-Click)
            </button>
            <div className="h-6 w-px bg-neutral-800 mx-1"></div>
            <button onClick={handleAutoDetect} disabled={!image || isProcessing} className="group flex items-center gap-2 px-4 py-2 bg-neutral-800 hover:bg-neutral-700 disabled:opacity-50 rounded-lg font-semibold transition-all shadow-sm active:scale-95 border border-neutral-700">
                <Scan size={18} className="text-indigo-400"/>
                Auto Detect
            </button>
            <div className="h-6 w-px bg-neutral-800 mx-1"></div>
            <button onClick={() => fileInputRef.current?.click()} className="flex items-center gap-2 px-4 py-2 bg-neutral-800 hover:bg-neutral-700 rounded-lg font-medium"><Upload size={18} />Upload</button>
            <input ref={fileInputRef} type="file" multiple accept="image/*" className="hidden" onChange={handleImageUpload} />
            
            <div className="flex bg-emerald-900/20 border border-emerald-900/50 rounded-lg p-0.5">
                <button onClick={() => setShowExportSettings(true)} className="px-3 py-1.5 hover:bg-emerald-900/40 rounded text-emerald-400 transition-colors" title="Export Settings">
                    <Settings size={18} />
                </button>
                <div className="w-px bg-emerald-900/50 my-1"></div>
                <button onClick={handleExportAll} disabled={pages.length === 0 || isProcessing} className="flex items-center gap-2 px-3 py-1.5 hover:bg-emerald-600 hover:text-white text-emerald-400 rounded font-semibold active:scale-95 disabled:opacity-50 disabled:grayscale transition-all">
                    <Download size={18} /> Export
                </button>
            </div>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-16 bg-[#161616] border-r border-neutral-800 flex flex-col items-center py-6 space-y-6 z-20">
            <ToolButton active={tool === 'select'} onClick={() => setTool('select')} icon={<MousePointer2 size={20} />} label="Select (V)" />
            <div className="w-8 h-px bg-neutral-800"></div>
            <ToolButton active={tool === 'rectangle'} onClick={() => setTool('rectangle')} icon={<Square size={20} />} label="Rect (R)" />
            <ToolButton active={tool === 'ellipse'} onClick={() => setTool('ellipse')} icon={<Circle size={20} />} label="Oval (E)" />
        </aside>

        <main className="flex-1 relative flex flex-col bg-[#090909] overflow-hidden">
            <div ref={containerRef} className="flex-1 overflow-auto relative p-12 scrollbar-thin scrollbar-thumb-neutral-800">
                <div className="min-w-full min-h-full flex items-center justify-center">
                    {!image ? (
                        <div className="text-center group cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                            <div className="mb-6 w-24 h-24 rounded-3xl bg-neutral-900 border-2 border-dashed border-neutral-800 flex items-center justify-center mx-auto group-hover:border-indigo-500/50">
                                <Upload size={32} className="text-neutral-700 group-hover:text-indigo-400" />
                            </div>
                            <h3 className="text-xl font-bold text-neutral-400 group-hover:text-neutral-200">Start by uploading pages</h3>
                            <p className="text-sm mt-2 text-neutral-600">Drag & drop or paste (Ctrl+V)</p>
                            <p className="mt-4 text-sm font-medium text-blue-500 animate-pulse">
                                mulai sekarang, bisa upload dan proses maksimal 10 gambar sekaligus
                            </p>
                        </div>
                    ) : (
                        <div className="relative">
                            {isProcessing && (
                                <div className="absolute inset-0 bg-indigo-600/10 backdrop-blur-[2px] z-10 flex items-center justify-center pointer-events-none rounded-lg border border-indigo-500/30">
                                  <div className="absolute top-0 left-0 w-full h-1 bg-indigo-500 animate-scanline"></div>
                                  <div className="bg-neutral-900/90 px-6 py-3 rounded-2xl text-indigo-400 font-bold border border-neutral-700 flex items-center gap-3"><RefreshCw size={20} className="animate-spin" /> 
                                    {isProcessing && !bubbles.some(b => b.status === 'translating') ? `Processing ${pages.length} Pages...` : (bubbles.some(b => b.status === 'translating') ? `Translating Page ${currentPageIndex + 1}...` : 'Processing...')}
                                  </div>
                                </div>
                            )}
                            
                            {/* Floating Delete Button for Selected Bubble */}
                            {selectedBubbleId && tool === 'select' && (() => {
                                const b = bubbles.find(b => b.id === selectedBubbleId);
                                if (!b) return null;
                                return (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setBubbles(prev => prev.filter(b => b.id !== selectedBubbleId));
                                            setSelectedBubbleId(null);
                                        }}
                                        className="absolute bg-red-500 text-white rounded-full p-1.5 shadow-lg hover:bg-red-600 transition-all hover:scale-110 z-50 flex items-center justify-center border-2 border-[#090909]"
                                        style={{
                                            left: (b.x + b.width) * zoom - 10,
                                            top: b.y * zoom - 10,
                                            width: 28,
                                            height: 28,
                                        }}
                                        title="Delete Bubble"
                                    >
                                        <X size={16} strokeWidth={3} />
                                    </button>
                                )
                            })()}

                            <canvas 
                                ref={canvasRef} 
                                onMouseDown={handleMouseDown} 
                                onMouseMove={handleMouseMove} 
                                onMouseUp={handleMouseUp} 
                                onMouseLeave={handleMouseUp} 
                                onDoubleClick={handleDoubleClick}
                                width={image.naturalWidth} 
                                height={image.naturalHeight} 
                                className="rounded shadow-2xl"
                                style={{ width: image.naturalWidth * zoom, height: image.naturalHeight * zoom, cursor: interactionMode === 'moving' ? 'grabbing' : (tool === 'select' ? 'default' : 'crosshair') }} 
                            />
                        </div>
                    )}
                </div>
            </div>

            {image && (
                <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-[#161616] border border-neutral-800 rounded-full shadow-2xl px-6 py-3 flex items-center gap-6 z-40">
                    <div className="flex items-center gap-2">
                        <button onClick={() => handleZoom(-0.1)} className="p-1.5 hover:bg-neutral-800 rounded-full text-neutral-400 hover:text-white transition-colors"><ZoomOut size={18} /></button>
                        <span className="text-sm font-mono w-12 text-center text-neutral-300">{Math.round(zoom * 100)}%</span>
                        <button onClick={() => handleZoom(0.1)} className="p-1.5 hover:bg-neutral-800 rounded-full text-neutral-400 hover:text-white transition-colors"><ZoomIn size={18} /></button>
                        <div className="w-px h-4 bg-neutral-800 mx-2"></div>
                        <button onClick={fitToScreen} className={`p-1.5 hover:bg-neutral-800 rounded-full transition-colors ${zoomMode === 'fit-screen' ? 'text-indigo-400 bg-neutral-800' : 'text-neutral-400 hover:text-white'}`} title="Fit to Screen"><Scan size={18} /></button>
                        <button onClick={fitToWidth} className={`p-1.5 hover:bg-neutral-800 rounded-full transition-colors ${zoomMode === 'fit-width' ? 'text-indigo-400 bg-neutral-800' : 'text-neutral-400 hover:text-white'}`} title="Fit to Width"><ArrowLeftRight size={18} /></button>
                    </div>

                    {pages.length > 1 && (
                        <>
                            <div className="w-px h-8 bg-neutral-800"></div>
                            <div className="flex items-center gap-3">
                                <button 
                                    onClick={() => setCurrentPageIndex(p => Math.max(0, p - 1))}
                                    disabled={currentPageIndex === 0}
                                    className="p-1.5 hover:bg-neutral-800 disabled:opacity-30 rounded-full text-neutral-400 hover:text-white transition-colors"
                                >
                                    <ChevronLeft size={20} />
                                </button>
                                <span className="text-sm font-medium text-neutral-300">
                                    Page {currentPageIndex + 1} <span className="text-neutral-600">/</span> {pages.length}
                                </span>
                                <button 
                                    onClick={() => setCurrentPageIndex(p => Math.min(pages.length - 1, p + 1))}
                                    disabled={currentPageIndex === pages.length - 1}
                                    className="p-1.5 hover:bg-neutral-800 disabled:opacity-30 rounded-full text-neutral-400 hover:text-white transition-colors"
                                >
                                    <ChevronRight size={20} />
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}
        </main>

        <aside className="w-80 bg-[#161616] border-l border-neutral-800 flex flex-col z-20">
            <div className="p-4 border-b border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <h3 className="font-bold text-neutral-200 flex items-center gap-2"><Layers size={18} className="text-indigo-500"/> Layers</h3>
                    <span className="text-xs font-mono bg-neutral-900 px-2 py-1 rounded text-neutral-500">{bubbles.length}</span>
                </div>
                
                {/* Bulk Layer Mode Toggles */}
                <div className="flex items-center bg-neutral-900 rounded-lg p-0.5 border border-neutral-800">
                    <button 
                        onClick={() => setAllBackgrounds('white')}
                        className="p-1.5 rounded-md hover:bg-neutral-800 text-neutral-400 hover:text-white transition-colors"
                        title="Set all to Whiteout"
                    >
                        <Eraser size={14} />
                    </button>
                    <div className="w-px h-3 bg-neutral-800 mx-0.5"></div>
                    <button 
                        onClick={() => setAllBackgrounds('transparent')}
                        className="p-1.5 rounded-md hover:bg-neutral-800 text-neutral-400 hover:text-indigo-400 transition-colors"
                        title="Set all to Transparent"
                    >
                        <Scan size={14} />
                    </button>
                    <div className="w-px h-3 bg-neutral-800 mx-0.5"></div>
                    <button 
                        onClick={() => setAllBackgrounds('solid')}
                        className="p-1.5 rounded-md hover:bg-neutral-800 text-neutral-400 hover:text-purple-400 transition-colors"
                        title="Set all to Smart Clean"
                    >
                        <Sparkles size={14} />
                    </button>
                </div>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin scrollbar-thumb-neutral-800">
                {bubbles.length === 0 ? (
                    <div className="text-center text-neutral-600 py-10 flex flex-col items-center">
                        <MousePointer2 size={32} className="mb-3 opacity-20" />
                        <p className="text-sm">No bubbles detected.</p>
                        <p className="text-xs mt-1">Draw or Auto-Detect to start.</p>
                    </div>
                ) : (
                    bubbles.map((bubble, i) => (
                        <div 
                            id={`layer-item-${bubble.id}`}
                            key={bubble.id}
                            onClick={() => setSelectedBubbleId(bubble.id)}
                            className={`group bg-neutral-900/50 border rounded-lg overflow-hidden transition-all hover:border-neutral-600 ${selectedBubbleId === bubble.id ? 'border-indigo-500 ring-1 ring-indigo-500/50 bg-neutral-900' : 'border-neutral-800'}`}
                        >
                            <div className="flex items-center p-3 gap-3 cursor-pointer" onClick={(e) => { e.stopPropagation(); toggleCollapse(bubble.id); setSelectedBubbleId(bubble.id); }}>
                                <div 
                                    className="w-8 h-8 rounded bg-neutral-800 flex items-center justify-center text-xs font-bold text-neutral-500 shrink-0 border border-neutral-700"
                                    style={{ backgroundColor: bubble.backgroundColor !== '#ffffff' ? bubble.backgroundColor : undefined, color: bubble.backgroundColor !== '#ffffff' ? '#000' : undefined }}
                                >
                                    {i + 1}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="text-xs text-neutral-500 font-mono mb-0.5 flex items-center gap-2">
                                        <span>#{bubble.id.slice(-4)}</span>
                                        {bubble.status === 'translating' && <RefreshCw size={10} className="animate-spin text-indigo-400" />}
                                        {bubble.status === 'done' && <div className="w-1.5 h-1.5 rounded-full bg-emerald-500"></div>}
                                        {bubble.status === 'error' && <AlertCircle size={10} className="text-red-500" />}
                                    </div>
                                    <div className="text-sm font-medium truncate text-neutral-300">
                                        {bubble.translatedText || <span className="text-neutral-600 italic">Waiting for text...</span>}
                                    </div>
                                </div>
                                <div className="flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <button 
                                        onClick={(e) => { e.stopPropagation(); cycleBackground(bubble.id); }}
                                        className="p-1 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white"
                                        title="Toggle Background Mode"
                                    >
                                        {bubble.background === 'transparent' ? <Circle size={14} className="text-indigo-400" /> : (bubble.background === 'solid' ? <Palette size={14} className="text-pink-400" /> : <Eraser size={14} />)}
                                    </button>
                                </div>
                                <ChevronDown size={14} className={`text-neutral-600 transition-transform ${!collapsedBubbleIds.has(bubble.id) ? 'rotate-180' : ''}`} />
                            </div>
                            
                            {!collapsedBubbleIds.has(bubble.id) && (
                                <div className="px-3 pb-3 pt-0 border-t border-neutral-800/50 mt-1 bg-black/20">
                                    <textarea 
                                        value={bubble.translatedText}
                                        onChange={(e) => setBubbles(prev => prev.map(b => b.id === bubble.id ? { ...b, translatedText: e.target.value } : b))}
                                        className="w-full bg-transparent text-sm text-neutral-300 outline-none resize-none h-20 mt-2 font-comic placeholder-neutral-700"
                                        placeholder="Enter translation..."
                                    />
                                    
                                    {/* Text Size Control Slider */}
                                    <div className="mt-3 flex items-center gap-3 px-1">
                                        <div className="flex items-center gap-2 text-neutral-500" title="Text Size">
                                            <Type size={14} />
                                        </div>
                                        <input 
                                            type="range"
                                            min="8"
                                            max="80"
                                            step="1"
                                            value={bubble.fontSize || (Math.round(Math.min(36, bubble.width / 5)))}
                                            onChange={(e) => {
                                                const newSize = parseInt(e.target.value);
                                                setBubbles(prev => prev.map(b => b.id === bubble.id ? { ...b, fontSize: newSize } : b));
                                            }}
                                            className="flex-1 h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-indigo-500 hover:accent-indigo-400 transition-all"
                                        />
                                        <span className="text-[10px] font-mono font-bold text-neutral-500 w-6 text-right">
                                            {bubble.fontSize || (Math.round(Math.min(36, bubble.width / 5)))}
                                        </span>
                                    </div>

                                    <div className="flex justify-between items-center mt-3">
                                        <div className="flex gap-2">
                                            <button 
                                                onClick={(e) => { e.stopPropagation(); setBubbles(prev => prev.filter(b => b.id !== bubble.id)); }}
                                                className="text-xs flex items-center gap-1 text-red-900 hover:text-red-400 px-2 py-1 rounded hover:bg-red-900/20 transition-colors"
                                            >
                                                <Trash2 size={12} /> Delete
                                            </button>
                                        </div>
                                        {bubble.cleanedImage && (
                                             <span className="text-[10px] uppercase font-bold text-emerald-500/50 border border-emerald-900/30 px-1.5 py-0.5 rounded bg-emerald-900/10">Cleaned</span>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>
            
            <div className="p-4 border-t border-neutral-800 bg-[#161616] relative">
                {/* Clean Menu Dropdown */}
                {showCleanMenu && (
                    <div className="absolute bottom-full left-4 right-4 mb-3 bg-[#202020] border border-neutral-700 rounded-xl shadow-2xl overflow-hidden z-50 flex flex-col animate-in slide-in-from-bottom-2 fade-in duration-200">
                        <button
                            onClick={() => { handleSmartCleanPage(); setShowCleanMenu(false); }}
                            className="flex items-center gap-3 px-4 py-3 hover:bg-neutral-700 text-left text-sm font-medium text-neutral-200 transition-colors border-b border-neutral-700/50"
                        >
                            <Sparkles size={16} className="text-indigo-400" />
                            <span>Current Page</span>
                        </button>
                        <button
                            onClick={() => { handleBatchSmartCleanAll(); setShowCleanMenu(false); }}
                            className="flex items-center gap-3 px-4 py-3 hover:bg-neutral-700 text-left text-sm font-medium text-neutral-200 transition-colors"
                        >
                            <Layers size={16} className="text-purple-400" />
                            <span>All Pages ({pages.length})</span>
                        </button>
                    </div>
                )}
                
                <div className="flex w-full shadow-lg shadow-indigo-900/20 rounded-xl overflow-hidden isolation-auto">
                    <button 
                        onClick={handleSmartCleanPage}
                        disabled={isProcessing || !image || bubbles.length === 0}
                        className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:grayscale text-white font-bold active:scale-95 transition-all flex items-center justify-center gap-2 border-r border-indigo-700/50 z-10"
                    >
                        {isProcessing ? <RefreshCw size={18} className="animate-spin"/> : <Sparkles size={18} />}
                        Smart Clean
                    </button>
                    <button 
                        onClick={() => setShowCleanMenu(!showCleanMenu)}
                        disabled={isProcessing || pages.length === 0}
                        className="px-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:grayscale text-white active:bg-indigo-700 transition-colors flex items-center justify-center z-10"
                    >
                        <ChevronDown size={18} className={`transition-transform duration-200 ${showCleanMenu ? 'rotate-180' : ''}`} />
                    </button>
                </div>
                
                <div className="mt-3 flex gap-2">
                    <button onClick={handleTranslateAll} disabled={isProcessing || bubbles.length === 0} className="flex-1 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg text-xs font-bold uppercase tracking-wider disabled:opacity-50">
                        Translate Text
                    </button>
                </div>
            </div>
        </aside>
      </div>
    </div>
  );
};
