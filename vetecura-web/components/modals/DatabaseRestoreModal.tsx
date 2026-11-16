"use client";

import React, { useState, useRef } from "react";
import {
  UploadCloud,
  X,
  AlertTriangle,
  CheckCircle2,
  Database,
  FileArchive,
  RefreshCw,
  Loader2,
  ShieldAlert,
} from "lucide-react";

interface DatabaseRestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  authToken: string | null;
  onSuccess: () => void;
}

export const DatabaseRestoreModal: React.FC<DatabaseRestoreModalProps> = ({
  isOpen,
  onClose,
  authToken,
  onSuccess,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [confirmationPhrase, setConfirmationPhrase] = useState("");
  const [isRestoring, setIsRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoreSuccess, setRestoreSuccess] = useState<any | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      if (
        !selected.name.endsWith(".sql") &&
        !selected.name.endsWith(".gz") &&
        !selected.name.endsWith(".sql.gz") &&
        !selected.name.endsWith(".dump")
      ) {
        setError("Please select a valid PostgreSQL backup file (.sql, .sql.gz, or .dump)");
        return;
      }
      setError(null);
      setFile(selected);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const selected = e.dataTransfer.files[0];
      if (
        !selected.name.endsWith(".sql") &&
        !selected.name.endsWith(".gz") &&
        !selected.name.endsWith(".sql.gz") &&
        !selected.name.endsWith(".dump")
      ) {
        setError("Please upload a valid PostgreSQL backup file (.sql or .sql.gz)");
        return;
      }
      setError(null);
      setFile(selected);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError("Please select a database backup file to restore.");
      return;
    }
    if (confirmationPhrase.trim().toUpperCase() !== "CONFIRM-RESTORE") {
      setError("Please type 'CONFIRM-RESTORE' in all caps to authorize database recovery.");
      return;
    }

    setIsRestoring(true);
    setError(null);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("confirmation_phrase", confirmationPhrase.trim().toUpperCase());

    const apiBase =
      typeof window !== "undefined" && window.location.origin
        ? `${window.location.origin}/api/v1`
        : "http://localhost:8000/api/v1";

    try {
      const res = await fetch(`${apiBase}/system/backup/restore`, {
        method: "POST",
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Database restoration failed. Please check file format.");
      }

      setRestoreSuccess(data);
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred during database restoration.");
    } finally {
      setIsRestoring(false);
    }
  };

  const handleClose = () => {
    if (isRestoring) return;
    setFile(null);
    setConfirmationPhrase("");
    setError(null);
    setRestoreSuccess(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden animate-fade-in flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-100 text-amber-800 rounded-2xl">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">
                Restore Database from Snapshot
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Recover system state from a verified .sql or .sql.gz backup
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={isRestoring}
            className="text-slate-400 hover:text-slate-600 disabled:opacity-50 p-1 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {restoreSuccess ? (
            <div className="space-y-4 py-4 text-center">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-2">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h4 className="text-lg font-black text-slate-900">
                Database Successfully Restored!
              </h4>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                All records, inventory tables, and catalog items have been restored from{" "}
                <span className="font-bold text-slate-900">{restoreSuccess.filename}</span>. An audited entry and Telegram alert have been recorded.
              </p>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left font-mono text-[11px] text-slate-700 space-y-1">
                <div>• Method: {restoreSuccess.method}</div>
                <div>• Restored By: {restoreSuccess.restored_by}</div>
                <div>• Timestamp: {restoreSuccess.timestamp}</div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onSuccess();
                    window.location.reload();
                  }}
                  className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 mx-auto"
                >
                  <RefreshCw className="w-4 h-4" />
                  Reload Live Dashboard
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleRestore} className="space-y-5">
              {/* File Dropzone */}
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Select Backup Snapshot File (.sql or .sql.gz)
                </label>
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-colors ${
                    file
                      ? "border-emerald-400 bg-emerald-50/40"
                      : "border-slate-300 hover:border-slate-400 bg-slate-50/60"
                  }`}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    accept=".sql,.gz,.dump"
                    className="hidden"
                  />
                  {file ? (
                    <div className="flex items-center justify-center gap-3 text-emerald-800">
                      <FileArchive className="w-8 h-8 text-emerald-600" />
                      <div className="text-left">
                        <div className="font-black text-sm">{file.name}</div>
                        <div className="text-[11px] text-emerald-700">
                          {(file.size / 1024).toFixed(1)} KB • Ready to restore
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <UploadCloud className="w-8 h-8 text-slate-400 mx-auto mb-1" />
                      <p className="font-bold text-slate-700">
                        Click or drag & drop backup file here
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Supports Telegram daily backups or local .sql / .sql.gz exports
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Warning Banner */}
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1 text-amber-900 leading-relaxed">
                  <span className="font-black uppercase tracking-wider text-[11px] block">
                    Important Disaster Recovery Notice
                  </span>
                  Restoring will override the current operational database with the state contained in this backup snapshot. Ensure current staff have concluded active barcode scans before proceeding.
                </div>
              </div>

              {/* Confirmation Input */}
              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700">
                  Type <span className="font-mono text-rose-600 select-all font-black">CONFIRM-RESTORE</span> to authorize:
                </label>
                <input
                  type="text"
                  required
                  placeholder="CONFIRM-RESTORE"
                  value={confirmationPhrase}
                  onChange={(e) => setConfirmationPhrase(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-mono text-xs uppercase outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 bg-white"
                />
              </div>

              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-medium flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Actions */}
              <div className="pt-2 flex justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isRestoring}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    !file ||
                    confirmationPhrase.trim().toUpperCase() !== "CONFIRM-RESTORE" ||
                    isRestoring
                  }
                  className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-black rounded-xl shadow-md transition-all cursor-pointer flex items-center gap-2"
                >
                  {isRestoring ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Restoring Database...
                    </>
                  ) : (
                    <>
                      <Database className="w-4 h-4" />
                      Restore Database Now
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
