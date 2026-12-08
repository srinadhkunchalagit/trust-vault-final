import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Lock,
  UploadCloud,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, formatFileSize } from '../lib/api';

const ALLOWED_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.txt',
  '.csv',
  '.md',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
];

const MAX_SIZE_BYTES = 25 * 1024 * 1024;

export interface DocumentUploadPanelProps {
  onUploadComplete: () => void;
  onNotify: (type: 'success' | 'error', title: string, message?: string) => void;
  idPrefix?: string;
}

export function DocumentUploadPanel({
  onUploadComplete,
  onNotify,
  idPrefix = 'dashboard',
}: DocumentUploadPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [documentName, setDocumentName] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<
    'Waiting for file' | 'File selected' | 'Uploading...' | 'Uploaded successfully' | 'Upload failed'
  >('Waiting for file');
  const [lastUploadedDoc, setLastUploadedDoc] = useState<{
    documentName: string;
    fileType: string;
    fileSize: number;
  } | null>(null);

  const validateAndSelectFile = (file: File) => {
    setUploadError(null);
    setUploadSuccess(null);

    const dotIndex = file.name.lastIndexOf('.');
    const ext = dotIndex >= 0 ? file.name.slice(dotIndex).toLowerCase() : '';

    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setSelectedFile(null);
      setUploadStatus('Upload failed');
      setUploadError(
        `Unsupported file format (${ext || 'unknown'}). Allowed: PDF, DOC, DOCX, XLS, XLSX, TXT, CSV, MD, JSON, PNG, JPG, WEBP, GIF.`
      );
      return;
    }

    if (file.size <= 0) {
      setSelectedFile(null);
      setUploadStatus('Upload failed');
      setUploadError('The selected file is empty.');
      return;
    }

    if (file.size > MAX_SIZE_BYTES) {
      setSelectedFile(null);
      setUploadStatus('Upload failed');
      setUploadError('File exceeds the 25 MB maximum upload size.');
      return;
    }

    setSelectedFile(file);
    setLastUploadedDoc(null);
    const defaultName = (dotIndex > 0 ? file.name.slice(0, dotIndex) : file.name).trim();
    setDocumentName(defaultName);
    setUploadStatus('File selected');
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      validateAndSelectFile(file);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      validateAndSelectFile(file);
    }
  };

  const handleClearSelection = () => {
    setSelectedFile(null);
    setLastUploadedDoc(null);
    setDocumentName('');
    setUploadError(null);
    setUploadSuccess(null);
    setUploadStatus('Waiting for file');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    setUploadSuccess(null);

    if (!selectedFile) {
      setUploadError('Please select a file before uploading.');
      return;
    }

    setUploadStatus('Uploading...');
    try {
      const formData = new FormData();
      formData.append('documentName', documentName.trim());
      formData.append('file', selectedFile);

      const res = await apiRequest<{
        document: { documentName: string; fileType: string; originalFileName: string };
      }>('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });

      setLastUploadedDoc({
        documentName: res.document.documentName,
        fileType: res.document.fileType,
        fileSize: selectedFile.size,
      });
      setUploadStatus('Uploaded successfully');
      setUploadSuccess(
        `Document "${res.document.documentName}" (${res.document.fileType}) has been stored privately.`
      );
      setSelectedFile(null);
      setDocumentName('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      onNotify(
        'success',
        'Document uploaded',
        `"${res.document.documentName}" is now saved permanently.`
      );
      onUploadComplete();
    } catch (err) {
      setUploadStatus('Upload failed');
      const message = err instanceof ApiError ? err.message : 'Unable to upload document.';
      setUploadError(message);
      onNotify('error', 'Upload error', message);
    }
  };

  const selectedFileType = selectedFile
    ? selectedFile.name.split('.').pop()?.toUpperCase() || 'FILE'
    : lastUploadedDoc?.fileType || '—';

  const statusDocumentName = selectedFile
    ? documentName.trim() || '—'
    : lastUploadedDoc?.documentName || '—';

  const statusFileSize = selectedFile
    ? formatFileSize(selectedFile.size)
    : lastUploadedDoc
      ? formatFileSize(lastUploadedDoc.fileSize)
      : '—';

  const fileInputId = `${idPrefix}-file-upload`;
  const docNameInputId = `${idPrefix}-document-name`;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-6">
        <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#E4E7EC]">
          <div>
            <h3 className="font-display text-base font-semibold text-[#1D2939]">
              Upload Document
            </h3>
            <p className="text-xs text-[#667085] mt-0.5">
              Select a file from your device to save it privately in TrustVault.
            </p>
          </div>
        </div>

        <form onSubmit={handleUploadSubmit} className="space-y-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              dragActive
                ? 'border-[#6B91C9] bg-[#EEF3FB]/60'
                : 'border-[#E4E7EC] bg-[#F7F9FC] hover:border-[#6B91C9]/60'
            }`}
          >
            <UploadCloud className="w-8 h-8 text-[#6B91C9] mx-auto" />
            <p className="mt-2.5 text-sm font-medium text-[#1D2939]">
              Drag and drop a file here, or browse from your device
            </p>
            <p className="mt-1 text-xs text-[#667085]">
              PDF, DOC, DOCX, XLS, XLSX, TXT, CSV, MD, JSON, PNG, JPG, WEBP, GIF (Max 25 MB)
            </p>
            <div className="mt-4">
              <input
                ref={fileInputRef}
                type="file"
                accept={ALLOWED_EXTENSIONS.join(',')}
                onChange={handleFileChange}
                className="hidden"
                id={fileInputId}
              />
              <label
                htmlFor={fileInputId}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] px-4 py-2 text-xs font-semibold text-[#344054] cursor-pointer transition-colors"
              >
                Choose File
              </label>
            </div>
          </div>

          {selectedFile && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl border border-[#D1E0F6] bg-[#EEF3FB] px-4 py-3 text-sm text-[#1D2939]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#537AB5] shrink-0" />
                <span className="font-medium truncate">
                  File selected: {selectedFile.name}
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearSelection}
                className="p-1 text-[#667085] hover:text-[#1D2939] rounded-md shrink-0 cursor-pointer"
                aria-label="Clear selected file"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div>
            <label
              htmlFor={docNameInputId}
              className="block text-sm font-medium text-[#344054] mb-1.5"
            >
              Document Name
            </label>
            <input
              id={docNameInputId}
              type="text"
              value={documentName}
              onChange={(e) => setDocumentName(e.target.value)}
              maxLength={120}
              placeholder="Auto-filled from selected file or enter a custom name"
              className="w-full rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-2.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
            />
          </div>

          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{uploadError}</span>
            </div>
          )}

          {uploadSuccess && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[#ABEFC6] bg-[#ECFDF3] px-4 py-3 text-sm text-[#067647]"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{uploadSuccess}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#E4E7EC]">
            <button
              type="submit"
              disabled={!selectedFile || uploadStatus === 'Uploading...'}
              className="inline-flex items-center gap-2 rounded-lg bg-[#6B91C9] hover:bg-[#537AB5] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold px-5 py-2.5 transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              <span>{uploadStatus === 'Uploading...' ? 'Uploading...' : 'Upload Document'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* File & Status Card */}
      <aside className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#E4E7EC]">
          <FileText className="w-4 h-4 text-[#6B91C9]" />
          <h3 className="font-display text-base font-semibold text-[#1D2939]">Upload Status</h3>
        </div>

        <dl className="space-y-3 text-sm">
          <div className="flex items-start justify-between gap-4">
            <dt className="text-[#667085]">Document Name</dt>
            <dd className="font-medium text-[#1D2939] text-right break-all">
              {statusDocumentName}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-[#667085]">File Type</dt>
            <dd className="font-mono-tabular text-xs font-medium text-[#1D2939]">
              {selectedFileType}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-[#667085]">File Size</dt>
            <dd className="font-mono-tabular text-xs text-[#344054]">
              {statusFileSize}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-[#667085]">Upload Status</dt>
            <dd
              className={`text-xs font-semibold ${
                uploadStatus === 'Uploaded successfully'
                  ? 'text-[#16A34A]'
                  : uploadStatus === 'Upload failed'
                    ? 'text-[#D92D20]'
                    : uploadStatus === 'File selected' || uploadStatus === 'Uploading...'
                      ? 'text-[#537AB5]'
                      : 'text-[#667085]'
              }`}
            >
              {uploadStatus}
            </dd>
          </div>
        </dl>
      </aside>
    </section>
  );
}

interface DocumentUploadModalProps {
  onClose: () => void;
  onUploadComplete: () => void;
  onNotify: (type: 'success' | 'error', title: string, message?: string) => void;
}

export function DocumentUploadModal({
  onClose,
  onUploadComplete,
  onNotify,
}: DocumentUploadModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1D2939]/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="bg-[#F7F9FC] border border-[#E4E7EC] rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="px-6 py-4 bg-[#FFFFFF] border-b border-[#E4E7EC] flex items-center justify-between gap-3 sticky top-0 z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EEF3FB] text-[#537AB5] flex items-center justify-center shrink-0">
              <UploadCloud className="w-4 h-4" />
            </div>
            <h2
              id="upload-modal-title"
              className="font-display text-base font-semibold text-[#1D2939]"
            >
              Upload File
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#667085] hover:text-[#1D2939] rounded-lg hover:bg-[#F7F9FC] cursor-pointer"
            aria-label="Close upload modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6">
          <DocumentUploadPanel
            idPrefix="modal"
            onUploadComplete={onUploadComplete}
            onNotify={onNotify}
          />
        </div>
      </div>
    </div>
  );
}
