import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { AlertCircle, FileWarning, Lock, X, ZoomIn, ZoomOut } from 'lucide-react';
import { ApiError, apiRequest, formatFileSize } from '../lib/api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface DocumentMetadata {
  documentName: string;
  originalFileName: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  ownerUsername: string;
  accessMode: 'OWNER' | 'VIEW' | 'DOWNLOAD';
  previewable: boolean;
}

interface DocumentViewerModalProps {
  documentId: string;
  onClose: () => void;
}

function PdfCanvasViewer({
  pdfBytes,
  zoom,
}: {
  pdfBytes: Uint8Array;
  zoom: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pageCount, setPageCount] = useState<number>(0);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    async function renderPdf() {
      const container = containerRef.current;
      if (!container) return;

      setRendering(true);
      setRenderError(null);
      container.innerHTML = '';

      try {
        loadingTask = pdfjsLib.getDocument({
          data: pdfBytes.slice(),
          useSystemFonts: true,
        });
        const pdfDocument = await loadingTask.promise;
        if (cancelled) return;

        setPageCount(pdfDocument.numPages);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        for (let pageNum = 1; pageNum <= pdfDocument.numPages; pageNum++) {
          if (cancelled) break;
          const page = await pdfDocument.getPage(pageNum);
          if (cancelled) break;

          const baseViewport = page.getViewport({ scale: 1 });
          const containerWidth = Math.max((container.clientWidth || 760) - 32, 320);
          const fitScale = Math.min(containerWidth / baseViewport.width, 1.5);
          const effectiveScale = fitScale * zoom;
          const viewport = page.getViewport({ scale: effectiveScale });

          const pageWrapper = document.createElement('div');
          pageWrapper.className =
            'bg-white border border-[#E4E7EC] rounded-lg shadow-xs overflow-hidden mx-auto';
          pageWrapper.style.width = `${Math.floor(viewport.width)}px`;

          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d');
          if (!context) continue;

          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.style.display = 'block';

          context.setTransform(dpr, 0, 0, dpr, 0, 0);
          pageWrapper.appendChild(canvas);
          container.appendChild(pageWrapper);

          await page.render({
            canvasContext: context,
            viewport,
            canvas,
          }).promise;
        }
      } catch (err) {
        if (!cancelled) {
          console.error('PDF render error:', err);
          setRenderError('Unable to render this PDF document in the preview viewer.');
        }
      } finally {
        if (!cancelled) {
          setRendering(false);
        }
      }
    }

    renderPdf();

    return () => {
      cancelled = true;
      if (loadingTask) {
        loadingTask.destroy().catch(() => {
          // Ignore cleanup failure
        });
      }
    };
  }, [pdfBytes, zoom]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {renderError ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="max-w-md w-full bg-[#FFFFFF] border border-[#FECDCA] rounded-xl p-6 text-center">
            <AlertCircle className="w-8 h-8 text-[#D92D20] mx-auto" />
            <h3 className="mt-3 font-display text-base font-semibold text-[#1D2939]">Preview Unavailable</h3>
            <p className="mt-1.5 text-sm text-[#667085]">{renderError}</p>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-3 px-1 text-xs text-[#667085]">
            <span>
              {rendering
                ? 'Rendering PDF pages...'
                : `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`}
            </span>
          </div>
          <div
            ref={containerRef}
            onContextMenu={(e) => e.preventDefault()}
            className="flex-1 overflow-auto space-y-4 pb-2 select-none"
          />
        </div>
      )}
    </div>
  );
}

export function DocumentViewerModal({ documentId, onClose }: DocumentViewerModalProps) {
  const [metadata, setMetadata] = useState<DocumentMetadata | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdObjectUrl: string | null = null;

    async function loadDocument() {
      setLoading(true);
      setError(null);
      setBlobUrl(null);
      setPdfBytes(null);
      setTextContent(null);
      setZoom(1);

      try {
        const metaRes = await apiRequest<{ document: DocumentMetadata }>(
          `/api/documents/${encodeURIComponent(documentId)}/metadata`
        );
        if (!active) return;

        const doc = metaRes.document;
        setMetadata(doc);

        if (!doc.previewable) {
          setLoading(false);
          return;
        }

        const viewResponse = await fetch(`/api/documents/${encodeURIComponent(documentId)}/view`, {
          method: 'GET',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
          credentials: 'include',
        });

        if (!viewResponse.ok) {
          let errMsg = 'Unable to view this document.';
          try {
            const payload = await viewResponse.json();
            if (payload && typeof payload.error === 'string') {
              errMsg = payload.error;
            }
          } catch {
            // Keep default message
          }
          throw new ApiError(errMsg, viewResponse.status);
        }

        const mime = doc.mimeType.toLowerCase();
        if (mime.includes('application/pdf')) {
          const buffer = await viewResponse.arrayBuffer();
          if (active) setPdfBytes(new Uint8Array(buffer));
        } else if (mime.startsWith('text/') || mime.includes('application/json')) {
          const text = await viewResponse.text();
          if (active) setTextContent(text);
        } else {
          const blob = await viewResponse.blob();
          createdObjectUrl = URL.createObjectURL(blob);
          if (active) setBlobUrl(createdObjectUrl);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Failed to open document preview.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadDocument();

    return () => {
      active = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [documentId]);

  const mimeLower = metadata?.mimeType.toLowerCase() || '';
  const isPdf = mimeLower.includes('application/pdf');
  const isImage = mimeLower.startsWith('image/');
  const isText = mimeLower.startsWith('text/') || mimeLower.includes('application/json');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1D2939]/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="viewer-modal-title"
    >
      <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-2xl max-w-5xl w-full h-[88vh] flex flex-col shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4E7EC] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="viewer-modal-title" className="font-display text-lg font-semibold text-[#1D2939] truncate">
              {metadata ? metadata.documentName : 'Secure Document Viewer'}
            </h2>
            {metadata && (
              <p className="text-xs text-[#667085] mt-0.5 flex flex-wrap items-center gap-2">
                <span>{metadata.fileType}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">{formatFileSize(metadata.fileSize)}</span>
                <span aria-hidden="true">·</span>
                <span>Owner: {metadata.ownerUsername}</span>
                {metadata.accessMode === 'VIEW' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#16A34A] font-medium">View Only</span>
                  </>
                )}
                {metadata.accessMode === 'DOWNLOAD' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#537AB5] font-medium">Download</span>
                  </>
                )}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isPdf && pdfBytes && !error && !loading && (
              <div className="flex items-center gap-1 border border-[#E4E7EC] rounded-lg bg-[#F7F9FC] p-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
                  className="p-1 text-[#475467] hover:text-[#1D2939] rounded hover:bg-white cursor-pointer"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="px-1.5 text-xs font-mono-tabular text-[#344054]">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
                  className="p-1 text-[#475467] hover:text-[#1D2939] rounded hover:bg-white cursor-pointer"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#667085] hover:text-[#1D2939] rounded-lg hover:bg-[#F7F9FC] shrink-0 cursor-pointer"
              aria-label="Close document viewer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[#F7F9FC] overflow-auto p-4 sm:p-6 flex flex-col min-h-0">
          {loading ? (
            <div className="flex-1 flex items-center justify-center">
              <p className="text-sm font-medium text-[#667085]">Verifying permission and loading secure preview...</p>
            </div>
          ) : error ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="max-w-md w-full bg-[#FFFFFF] border border-[#FECDCA] rounded-xl p-6 text-center">
                <AlertCircle className="w-8 h-8 text-[#D92D20] mx-auto" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#1D2939]">Access Restricted</h3>
                <p className="mt-1.5 text-sm text-[#667085]">{error}</p>
              </div>
            </div>
          ) : metadata && !metadata.previewable ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="max-w-md w-full bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-6 text-center">
                <FileWarning className="w-8 h-8 text-[#D97706] mx-auto" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#1D2939]">
                  In-Browser Preview Not Supported
                </h3>
                <p className="mt-1.5 text-sm text-[#667085] leading-relaxed">
                  {metadata.fileType} files ({metadata.originalFileName}) cannot be previewed directly inside the browser.
                </p>
              </div>
            </div>
          ) : isPdf && pdfBytes ? (
            <PdfCanvasViewer pdfBytes={pdfBytes} zoom={zoom} />
          ) : isImage && blobUrl ? (
            <div className="flex-1 flex items-center justify-center">
              <img
                src={blobUrl}
                alt={metadata?.documentName || 'Document preview'}
                onContextMenu={(e) => {
                  if (metadata?.accessMode === 'VIEW') e.preventDefault();
                }}
                className="max-w-full max-h-full object-contain rounded-lg border border-[#E4E7EC] bg-white shadow-xs"
              />
            </div>
          ) : isText && textContent !== null ? (
            <div className="flex-1 bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-5 overflow-auto">
              <pre className="text-xs sm:text-sm font-mono-tabular text-[#1D2939] whitespace-pre-wrap break-words leading-relaxed">
                {textContent}
              </pre>
            </div>
          ) : null}
        </div>

        <div className="px-6 py-3 border-t border-[#E4E7EC] bg-[#FFFFFF] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-[#667085]">
            <Lock className="w-3.5 h-3.5 text-[#6B91C9]" />
            <span>Authorized private stream.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] text-[#344054] text-xs font-semibold px-3.5 py-1.5 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
