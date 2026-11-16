"use client";

import React, { useState } from "react";
import { AlertTriangle, RotateCcw, Trash2, X, CheckCircle2, ShieldAlert, Sparkles, RefreshCw } from "lucide-react";

interface FactoryResetModalProps {
  isOpen: boolean;
  onClose: () => void;
  authToken?: string | null;
  onSuccess: () => void;
}

export const FactoryResetModal: React.FC<FactoryResetModalProps> = ({
  isOpen,
  onClose,
  authToken,
  onSuccess,
}) => {
  const [mode, setMode] = useState<"full" | "transactions_only">("full");
  const [confirmText, setConfirmText] = useState("");
  const [reason, setReason] = useState("Transitioning system from testing to live production");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [successDetails, setSuccessDetails] = useState<any>(null);

  if (!isOpen) return null;

  const isConfirmationValid = confirmText.trim().toUpperCase() === "CONFIRM-FACTORY-RESET";

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfirmationValid) {
      setError("Please type 'CONFIRM-FACTORY-RESET' exactly to proceed.");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const baseUrl = typeof window !== "undefined" && window.location.origin
        ? `${window.location.origin}/api/v1`
        : "http://localhost:8000/api/v1";

      const token = authToken || (typeof window !== "undefined" ? localStorage.getItem("vetecura_token") || sessionStorage.getItem("vetecura_token") : "");

      const res = await fetch(`${baseUrl}/system/factory-reset`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmation_phrase: confirmText.trim().toUpperCase(),
          mode: mode,
          reason: reason.trim() || "Production zero-state reset",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail?.message || data.detail || "Factory reset failed.");
      }

      // Clear local browser cache
      if (typeof window !== "undefined") {
        localStorage.removeItem("vetecura_pos");
        localStorage.removeItem("vetecura_sos");
        localStorage.removeItem("vetecura_scanned_cache");
      }

      setIsSuccess(true);
      setSuccessDetails(data);
    } catch (err: any) {
      setError(err.message || "Failed to execute factory reset");
    } finally {
      setIsLoading(false);
    }
  };

  const handleFinish = () => {
    setIsSuccess(false);
    setConfirmText("");
    onClose();
    onSuccess();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
      <div
        className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-red-200 overflow-hidden flex flex-col relative animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-red-100 bg-red-50/70 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-red-600 text-white flex items-center justify-center shadow-md shadow-red-600/30">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black text-slate-900">System Factory Reset</h3>
                <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded-full bg-red-100 text-red-800 border border-red-200">
                  Danger Zone
                </span>
              </div>
              <p className="text-xs text-red-700 font-medium">Start from zero for live production deployment</p>
            </div>
          </div>
          {!isLoading && (
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Success View */}
        {isSuccess ? (
          <div className="p-8 text-center space-y-5">
            <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h4 className="text-lg font-black text-slate-900">System Reset Successfully!</h4>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                All test transactions and inventory records have been cleared. Vetecura IMS is in a clean zero-state, ready for production use.
              </p>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-left text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500 font-bold">Execution Mode:</span>
                <span className="font-mono font-bold text-slate-900">{successDetails?.mode?.toUpperCase()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-bold">Admin Account:</span>
                <span className="font-bold text-emerald-700">{successDetails?.retained_admin} (Preserved)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-bold">Database Status:</span>
                <span className="font-bold text-emerald-700">Clean Production Genesis Block Created</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleFinish}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-2xl shadow-lg shadow-emerald-600/25 transition-all cursor-pointer"
            >
              Reload Fresh Dashboard
            </button>
          </div>
        ) : (
          <form onSubmit={handleReset} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
            {error && (
              <div className="p-3 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Warning Box */}
            <div className="p-4 bg-amber-50/80 border border-amber-200/90 rounded-2xl text-xs space-y-1.5">
              <div className="flex items-center gap-2 font-black text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Please Read Carefully:</span>
              </div>
              <p className="text-amber-800 leading-relaxed text-[11px]">
                This action is <strong>irreversible</strong>. It will permanently purge all test purchase orders, customer shipments, barcodes, scanned ledger items, and physical stock history so that you can begin live production with clean numbers.
              </p>
            </div>

            {/* Mode Selection */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Select Reset Scope
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode("full")}
                  className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    mode === "full"
                      ? "border-red-600 bg-red-50/60 ring-2 ring-red-500/20 text-red-950 font-bold shadow-xs"
                      : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Trash2 className="w-4 h-4 text-red-600" />
                    <span className="text-xs font-black">Total Zero State (Recommended)</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1 leading-normal">
                    Wipes everything: test stock, orders, scans, plus test products, suppliers & customers. Keeps your Admin login intact.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setMode("transactions_only")}
                  className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    mode === "transactions_only"
                      ? "border-amber-600 bg-amber-50/60 ring-2 ring-amber-500/20 text-amber-950 font-bold shadow-xs"
                      : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <RotateCcw className="w-4 h-4 text-amber-600" />
                    <span className="text-xs font-black">Keep Master Catalog</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1 leading-normal">
                    Wipes all test stock, barcodes, and orders (stock = 0), but keeps your registered Products, Suppliers, and Customers.
                  </p>
                </button>
              </div>
            </div>

            {/* Reason */}
            <div>
              <label className="block text-[11px] font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                Audit Justification / Reason *
              </label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. End of testing phase, initial production zero-out"
                className="w-full px-4 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 outline-none focus:bg-white focus:border-slate-900 transition-all"
              />
            </div>

            {/* Confirmation input */}
            <div className="space-y-1.5 pt-1">
              <label className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">
                Type <span className="font-mono text-red-600 font-black">CONFIRM-FACTORY-RESET</span> to unlock:
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="CONFIRM-FACTORY-RESET"
                className="w-full px-4 py-2.5 text-xs font-mono font-bold uppercase rounded-xl border border-red-300 bg-red-50/30 text-red-950 outline-none focus:border-red-600 focus:bg-white tracking-widest transition-all"
                autoComplete="off"
              />
            </div>

            {/* Action Buttons */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={isLoading}
                className="px-5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!isConfirmationValid || isLoading}
                className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-black text-white transition-all shadow-md ${
                  isConfirmationValid && !isLoading
                    ? "bg-red-600 hover:bg-red-700 shadow-red-600/30 hover:scale-[1.01] cursor-pointer"
                    : "bg-slate-300 text-slate-500 cursor-not-allowed shadow-none"
                }`}
              >
                {isLoading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Wiping System...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>Execute Factory Reset</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
