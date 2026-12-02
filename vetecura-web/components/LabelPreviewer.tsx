"use client";

import { useState, useEffect } from "react";
import QRCode from "qrcode";
import { generateCode128DataUrl, generateCode128Svg } from "./code128";
import { PurchaseOrderRow, Product } from "./types";
import {
  Printer,
  QrCode,
  Barcode,
  PackagePlus,
  CheckCircle2,
  FileCode2,
  Download,
  Layers,
  LayoutGrid,
  ChevronDown,
  Sparkles,
  HelpCircle,
  Scissors,
} from "lucide-react";
import { CustomSelect } from "./CustomSelect";

interface Preset {
  code: string;
  name: string;
  dimensions: string;
  width_mm: number;
  height_mm: number;
  symbology: "QR" | "CODE128";
  defaultText: string;
  zplTemplate: string;
}

const PRESETS: Preset[] = [
  {
    code: "Line Barcode (50×25 mm)",
    name: "Standard Line Barcode (50mm × 25mm)",
    dimensions: "50mm × 25mm (Lines)",
    width_mm: 50,
    height_mm: 25,
    symbology: "CODE128",
    defaultText: "VET-PO20260041-0001",
    zplTemplate: "^XA\n^PW400\n^LL200\n^FO20,20^BCN,60,Y,N,N^FDVET-PO20260041-0001^FS\n^FO20,110^A0N,20,20^FDPharmaCare Laboratories^FS\n^XZ",
  },
  {
    code: "Standard (50×30 mm)",
    name: "Standard Sticker (50mm × 30mm)",
    dimensions: "50mm × 30mm (2\" × 1.2\")",
    width_mm: 50,
    height_mm: 30,
    symbology: "QR",
    defaultText: "VET-PO20260041-0001",
    zplTemplate: "^XA\n^PW400\n^LL240\n^FO20,20^BQN,2,4^FDMM,VET-PO20260041-0001^FS\n^FO130,25^A0N,24,24^FDVETECURA IMS^FS\n^FO130,55^A0N,18,18^FDPO-2026-0041^FS\n^FO130,80^A0N,16,16^FDVET-PO20260041-0001^FS\n^XZ",
  },
  {
    code: "Small (40×25 mm)",
    name: "Small Item Sticker (40mm × 25mm)",
    dimensions: "40mm × 25mm",
    width_mm: 40,
    height_mm: 25,
    symbology: "QR",
    defaultText: "VET-PO20260041-0001",
    zplTemplate: "^XA\n^PW320\n^LL200\n^FO15,15^BQN,2,3^FDMM,VET-PO20260041-0001^FS\n^FO100,20^A0N,20,20^FDVETECURA^FS\n^FO100,45^A0N,16,16^FDVET-PO20260041-0001^FS\n^XZ",
  },
  {
    code: "Large (75×50 mm)",
    name: "Big Box / Carton Sticker (75mm × 50mm)",
    dimensions: "75mm × 50mm (3\" × 2\")",
    width_mm: 75,
    height_mm: 50,
    symbology: "QR",
    defaultText: "VET-PO20260041-0001",
    zplTemplate: "^XA\n^PW600\n^LL400\n^FO30,30^BQN,2,6^FDMM,VET-PO20260041-0001^FS\n^FO200,40^A0N,32,32^FDVETECURA IMS^FS\n^FO200,85^A0N,24,24^FDPO-2026-0041^FS\n^FO200,120^A0N,20,20^FDVET-PO20260041-0001^FS\n^XZ",
  },
];

interface LabelPreviewerProps {
  poList?: PurchaseOrderRow[];
  products?: Product[];
  targetPoNumber?: string;
  targetSupplier?: string;
  expectedUnits?: number;
}

export default function LabelPreviewer({
  poList = [],
  products = [],
  targetPoNumber,
  targetSupplier,
  expectedUnits,
}: LabelPreviewerProps) {
  const availablePOs: PurchaseOrderRow[] = poList.length > 0 ? poList : [
    { po_number: "PO-2026-0041", supplier: "PharmaCare Laboratories", expected_units: 500, scanned_units: 0, status: "In Progress" },
    { po_number: "PO-2026-0040", supplier: "BioVet Vaccines Inc", expected_units: 777, scanned_units: 777, status: "Completed & Verified" },
    { po_number: "PO-2026-0039", supplier: "Apollo Industrial Tyres", expected_units: 200, scanned_units: 200, status: "Completed & Verified" },
  ];

  const [selectedPoNumber, setSelectedPoNumber] = useState<string>(targetPoNumber || availablePOs[0].po_number);
  const [selectedItemFilter, setSelectedItemFilter] = useState<string>("all");
  const [selectedPreset, setSelectedPreset] = useState<Preset>(PRESETS[0]);
  const [barcodeVal, setBarcodeVal] = useState<string>("");
  const [printLayoutMode, setPrintLayoutMode] = useState<"sheet_4x6" | "thermal_roll">("sheet_4x6");
  const [sheet4x6Grid, setSheet4x6Grid] = useState<18 | 15 | 12 | 10>(12);
  const [printQty, setPrintQty] = useState<number>(12);
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState<string>("");
  const [printStatus, setPrintStatus] = useState<string | null>(null);
  const [previewUnitNumber, setPreviewUnitNumber] = useState<number>(1);

  const currentPO = availablePOs.find((p) => p.po_number === selectedPoNumber) || null;

  // Resolve distinct products & quantities for the current PO
  interface ResolvedPOItem {
    productId: string;
    productName: string;
    sku: string;
    cleanSku: string;
    orderedQty: number;
  }

  const resolvedItems: ResolvedPOItem[] = (() => {
    if (currentPO && Array.isArray(currentPO.items) && currentPO.items.length > 0) {
      return currentPO.items.map((it: any, idx: number) => {
        const prod = products.find(
          (p) =>
            p.id === it.product_id ||
            p.sku === it.product_id ||
            (p.sku && it.sku && p.sku.toLowerCase() === it.sku.toLowerCase())
        );
        const rawSku = prod?.sku || it.sku || `ITEM${idx + 1}`;
        const rawName = prod?.name || it.name || `Item #${idx + 1}`;
        const cleanSku = rawSku.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
        return {
          productId: it.product_id || `prod-${idx}`,
          productName: rawName,
          sku: rawSku,
          cleanSku: cleanSku || `ITEM${idx + 1}`,
          orderedQty: Number(it.ordered_qty) || 1,
        };
      });
    }
    return [
      {
        productId: "default",
        productName: "Inventory Unit",
        sku: "GEN",
        cleanSku: "GEN",
        orderedQty: currentPO?.expected_units || 1,
      },
    ];
  })();

  const activeItemIndex = selectedItemFilter === "all" ? 0 : parseInt(selectedItemFilter, 10) || 0;
  const activePreviewItem = resolvedItems[activeItemIndex] || resolvedItems[0];

  useEffect(() => {
    setSelectedItemFilter("all");
    setPreviewUnitNumber(1);
  }, [selectedPoNumber]);

  useEffect(() => {
    setPreviewUnitNumber(1);
  }, [selectedItemFilter]);

  // Generate preview QR code instantly offline
  useEffect(() => {
    let activeVal = "";
    if (selectedPoNumber === "manual") {
      activeVal = selectedPreset.defaultText;
      setPrintQty(1);
    } else if (currentPO) {
      const cleanPO = currentPO.po_number.replace(/[^A-Za-z0-9]/g, "");
      const cleanSku = activePreviewItem?.cleanSku || "ITEM";
      const seqStr = String(previewUnitNumber).padStart(4, "0");
      activeVal = selectedPreset.symbology === "CODE128"
        ? `VET-${cleanSku}-${seqStr}`
        : `VET-${cleanPO}-${cleanSku}-${seqStr}`;

      if (selectedItemFilter === "all") {
        const total = resolvedItems.reduce((acc, i) => acc + i.orderedQty, 0);
        setPrintQty(total || currentPO.expected_units || 12);
      } else {
        setPrintQty(activePreviewItem?.orderedQty || 1);
      }
    } else {
      activeVal = selectedPreset.defaultText;
    }
    setBarcodeVal(activeVal);

    QRCode.toDataURL(activeVal || "VETECURA", { margin: 1, width: 220, errorCorrectionLevel: "M" })
      .then((url) => setPreviewQrDataUrl(url))
      .catch((err) => console.error("Error generating QR", err));
  }, [selectedPoNumber, currentPO?.po_number, selectedItemFilter, selectedPreset.code, previewUnitNumber, activePreviewItem?.cleanSku]);

  // Generate QR for specific code
  const handleGenerateQr = async (text: string): Promise<string> => {
    try {
      return await QRCode.toDataURL(text, { margin: 1, width: 240, errorCorrectionLevel: "M" });
    } catch (e) {
      return "";
    }
  };

  const handlePresetChange = (preset: Preset) => {
    setSelectedPreset(preset);
  };

  // 100% RELIABLE OFFLINE NATIVE PRINT ENGINE
  const handleRealPhysicalPrint = async (printAll: boolean = false) => {
    const poLabel = selectedPoNumber !== "manual" ? selectedPoNumber : "PO-CUSTOM";
    const cleanPO = selectedPoNumber !== "manual" ? selectedPoNumber.replace(/[^A-Za-z0-9]/g, "") : "MANUAL";

    const itemsToPrint = (selectedPoNumber === "manual" || !currentPO)
      ? [{ productName: "Manual Item", sku: "CUSTOM", cleanSku: "CUSTOM", orderedQty: printQty }]
      : (printAll || selectedItemFilter === "all"
          ? resolvedItems
          : [resolvedItems[parseInt(selectedItemFilter, 10)] || resolvedItems[0]]);

    // Calculate total stickers across selected items
    const totalToPrint = itemsToPrint.reduce((acc, it) => acc + (it.orderedQty || 1), 0);

    setPrintStatus(`Preparing ${totalToPrint} barcode stickers for printing...`);

    // Build the sticker list with per-item details
    const stickerDefinitions: Array<{
      unitBarcode: string;
      productName: string;
      sku: string;
      itemUnitIndex: number;
      itemTotalQty: number;
      overallIndex: number;
    }> = [];

    let overallIdx = 1;
    for (const item of itemsToPrint) {
      const qty = item.orderedQty || 1;
      for (let k = 1; k <= qty; k++) {
        const isLineBarcodePreset = selectedPreset.symbology === "CODE128";
        const unitBarcode = (selectedPoNumber === "manual")
          ? `${barcodeVal || "VET-MANUAL"}-${String(k).padStart(4, "0")}`
          : isLineBarcodePreset
            ? `VET-${item.cleanSku}-${String(k).padStart(4, "0")}`
            : `VET-${cleanPO}-${item.cleanSku}-${String(k).padStart(4, "0")}`;

        stickerDefinitions.push({
          unitBarcode,
          productName: item.productName,
          sku: item.sku,
          itemUnitIndex: k,
          itemTotalQty: qty,
          overallIndex: overallIdx++,
        });
      }
    }

    const isLineBarcodePreset = selectedPreset.symbology === "CODE128";

    // Generate either Code 128 Line Barcode or QR data URLs offline in parallel
    const labelItems = await Promise.all(
      stickerDefinitions.map(async (def) => {
        if (isLineBarcodePreset) {
          const barcodeSvg = generateCode128Svg(def.unitBarcode, 70);
          const barcodeDataUrl = generateCode128DataUrl(def.unitBarcode, 70);
          return {
            ...def,
            barcodeSvg,
            barcodeDataUrl,
            isLineBarcode: true,
          };
        } else {
          const qrDataUrl = await handleGenerateQr(def.unitBarcode);
          return {
            ...def,
            qrDataUrl,
            isLineBarcode: false,
          };
        }
      })
    );

    const is4x6 = printLayoutMode === "sheet_4x6";
    const cols = (sheet4x6Grid === 18 || sheet4x6Grid === 15) ? 3 : 2;
    const rows = (sheet4x6Grid === 10 || sheet4x6Grid === 15) ? 5 : 6;
    const perPage = is4x6 ? sheet4x6Grid : 1;

    const renderLabelItem = (item: any) => {
      if (item.isLineBarcode) {
        return `
          <div class="label-box line-barcode-label">
            <div class="line-inner">
              <div class="prod-header-row">
                <span class="prod-title" title="${item.productName}">${item.productName}</span>
                <span class="prod-unit-tag">#${item.itemUnitIndex}/${item.itemTotalQty}</span>
              </div>
              <div class="barcode-graphic-col">
                ${item.barcodeSvg}
              </div>
              <div class="prod-footer-row">
                <span class="barcode-text">${item.unitBarcode}</span>
                <span class="sku-po-tag">SKU: ${item.sku}</span>
              </div>
            </div>
          </div>
        `;
      } else {
        return `
          <div class="label-box qr-barcode-label">
            <div class="label-inner">
              <div class="qr-col">
                <img src="${item.qrDataUrl}" alt="QR" class="qr-image" />
              </div>
              <div class="info-col">
                <div class="brand">VETECURA IMS</div>
                <div class="prod-name" title="${item.productName}">${item.productName}</div>
                <div class="prod-sku">SKU: ${item.sku}</div>
                <div class="barcode-num">${item.unitBarcode}</div>
                <div class="footer-meta">
                  <span class="po-num">${poLabel}</span>
                  <span class="index">#${item.itemUnitIndex}/${item.itemTotalQty}</span>
                </div>
              </div>
            </div>
          </div>
        `;
      }
    };

    let contentHtml = "";
    if (is4x6) {
      for (let i = 0; i < labelItems.length; i += perPage) {
        const slice = labelItems.slice(i, i + perPage);
        contentHtml += `
          <div class="sheet-4x6-page">
            <div class="grid-container">
              ${slice.map(renderLabelItem).join("")}
            </div>
          </div>
        `;
      }
    } else {
      contentHtml = `
        <div class="roll-container">
          ${labelItems.map(renderLabelItem).join("")}
        </div>
      `;
    }

    const printWindow = window.open("", "_blank", "width=920,height=820");
    if (!printWindow) {
      alert("Please allow browser popups to open the sticker print window.");
      return;
    }

    const styles = is4x6 ? `
      /* 4 x 6 INCH SHEET (10.16cm x 15.24cm) - 2 COLUMNS (10 or 12 STICKERS) */
      @page {
        size: 101.6mm 152.4mm;
        margin: 2.5mm 3mm;
      }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        padding: 0;
        font-family: Arial, -apple-system, sans-serif;
        background: #ffffff;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .no-print-bar {
        background: #0f172a;
        color: #ffffff;
        padding: 10px 16px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 16px;
        border-radius: 8px;
        font-size: 12px;
      }
      .no-print-bar button {
        background: #059669;
        color: #ffffff;
        font-weight: bold;
        border: none;
        padding: 6px 14px;
        border-radius: 6px;
        cursor: pointer;
        font-size: 12px;
      }
      .sheet-4x6-page {
        width: 95.6mm;
        height: 147mm;
        margin: 0 auto;
        page-break-after: always;
        break-after: page;
        box-sizing: border-box;
        overflow: hidden;
      }
      .sheet-4x6-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .grid-container {
        display: grid;
        grid-template-columns: repeat(${cols}, ${cols === 3 ? "30.5mm" : "46.5mm"});
        grid-auto-rows: ${rows === 5 ? "28.2mm" : "23.3mm"};
        gap: 1.5mm ${cols === 3 ? "1.8mm" : "2.2mm"};
        justify-content: center;
        width: 100%;
      }
      .label-box {
        width: ${cols === 3 ? "30.5mm" : "46.5mm"};
        height: ${rows === 5 ? "28.2mm" : "23.3mm"};
        border: 0.5pt dashed #cbd5e1; /* Faint cut guidelines */
        border-radius: 1.5mm;
        background: #ffffff;
        padding: ${cols === 3 ? "1mm 1mm" : "1.5mm 1.5mm"};
        box-sizing: border-box;
        overflow: hidden;
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .line-barcode-label .line-inner {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
        width: 100%;
      }
      .line-barcode-label .prod-header-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        line-height: 1.1;
      }
      .line-barcode-label .prod-title {
        font-size: ${cols === 3 ? "5pt" : "6pt"};
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: ${cols === 3 ? "20mm" : "34mm"};
        color: #0f172a;
      }
      .line-barcode-label .prod-unit-tag {
        font-size: ${cols === 3 ? "4.5pt" : "5.5pt"};
        font-weight: 900;
        color: #059669;
      }
      .line-barcode-label .barcode-graphic-col {
        width: 100%;
        height: ${rows === 5 ? (cols === 3 ? "14.5mm" : "13.5mm") : (cols === 3 ? "11.5mm" : "11mm")};
        padding: 0 ${cols === 3 ? "0.4mm" : "1.2mm"}; /* Clear quiet zone buffer from cut border */
        margin: 0.4mm 0;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        background: #ffffff;
      }
      .line-barcode-label .barcode-graphic-col svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      .line-barcode-label .prod-footer-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        line-height: 1;
      }
      .line-barcode-label .barcode-text {
        font-family: monospace, Courier, monospace;
        font-size: ${cols === 3 ? "5.5pt" : "6.5pt"};
        font-weight: 900;
        color: #000000;
        letter-spacing: ${cols === 3 ? "0px" : "0.5px"};
      }
      .line-barcode-label .sku-po-tag {
        font-size: ${cols === 3 ? "4.8pt" : "5.5pt"};
        color: #475569;
        font-weight: 700;
      }
      .qr-barcode-label .label-inner {
        display: flex;
        align-items: center;
        gap: ${cols === 3 ? "1.1mm" : "2mm"};
        height: 100%;
        width: 100%;
      }
      .qr-barcode-label .qr-col {
        width: ${cols === 3 ? (rows === 5 ? "15mm" : "14mm") : (rows === 5 ? "20mm" : "18mm")};
        height: ${cols === 3 ? (rows === 5 ? "15mm" : "14mm") : (rows === 5 ? "20mm" : "18mm")};
        flex-shrink: 0;
        background: #ffffff;
      }
      .qr-barcode-label .qr-image {
        width: 100%;
        height: 100%;
        display: block;
      }
      .qr-barcode-label .info-col {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
        overflow: hidden;
      }
      .qr-barcode-label .brand {
        font-size: ${cols === 3 ? "4.2pt" : "5.2pt"};
        font-weight: 900;
        color: #64748b;
        letter-spacing: 0.3px;
        line-height: 1;
      }
      .qr-barcode-label .prod-name {
        font-size: ${cols === 3 ? "5.2pt" : "6pt"};
        font-weight: 800;
        line-height: 1.1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        color: #0f172a;
      }
      .qr-barcode-label .prod-sku {
        font-size: ${cols === 3 ? "4.6pt" : "5.5pt"};
        color: #059669;
        font-weight: bold;
        line-height: 1.1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .qr-barcode-label .barcode-num {
        font-size: ${cols === 3 ? "4.4pt" : "5.8pt"};
        font-weight: 900;
        font-family: monospace;
        line-height: 1.1;
        word-break: break-all;
        overflow-wrap: anywhere;
        color: #000000;
      }
      .qr-barcode-label .footer-meta {
        font-size: ${cols === 3 ? "4.2pt" : "5pt"};
        color: #64748b;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.8mm;
        line-height: 1;
      }
      .qr-barcode-label .po-num {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .qr-barcode-label .index {
        font-weight: 900;
        color: #059669;
        flex-shrink: 0;
      }
      @media screen {
        body {
          background: #f1f5f9;
          padding: 16px;
        }
        .sheet-4x6-page {
          background: #ffffff;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          margin-bottom: 24px;
          border-radius: 4px;
          zoom: 1.45;
        }
      }
      @media print {
        .no-print-bar { display: none !important; }
        body { margin: 0; padding: 0; background: #ffffff; }
        .sheet-4x6-page {
          width: 95.6mm;
          height: 147mm;
          margin: 0 auto;
          box-shadow: none;
          zoom: 1 !important;
        }
      }
    ` : `
      /* DEDICATED CONTINUOUS THERMAL ROLL PRINTER (Zebra, TSC, TVS, Dymo) */
      @page {
        size: ${selectedPreset.width_mm}mm ${selectedPreset.height_mm}mm;
        margin: 0mm;
      }
      * {
        box-sizing: border-box;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: ${selectedPreset.width_mm}mm;
        background: #ffffff;
        font-family: Arial, -apple-system, sans-serif;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .no-print-bar {
        background: #0f172a;
        color: #ffffff;
        padding: 10px 15px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 8px;
      }
      .no-print-bar button {
        background: #059669;
        color: #ffffff;
        font-weight: bold;
        border: none;
        padding: 6px 14px;
        border-radius: 6px;
        cursor: pointer;
      }
      .roll-container {
        display: block;
        margin: 0;
        padding: 0;
      }
      .label-box {
        width: ${selectedPreset.width_mm}mm;
        height: ${selectedPreset.height_mm}mm;
        max-width: ${selectedPreset.width_mm}mm;
        max-height: ${selectedPreset.height_mm}mm;
        border: none !important;
        box-sizing: border-box;
        overflow: hidden;
        page-break-after: always;
        break-after: page;
        padding: 1.5mm 2mm;
      }
      .label-box:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .line-barcode-label .line-inner {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
        width: 100%;
      }
      .line-barcode-label .prod-header-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        line-height: 1.1;
      }
      .line-barcode-label .prod-title {
        font-size: 6pt;
        font-weight: 800;
        color: #0f172a;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 36mm;
      }
      .line-barcode-label .prod-unit-tag {
        font-size: 5.5pt;
        font-weight: 900;
        color: #059669;
      }
      .line-barcode-label .barcode-graphic-col {
        width: 100%;
        height: 13.5mm;
        margin: 0.4mm 0;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        background: #ffffff;
      }
      .line-barcode-label .barcode-graphic-col svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      .line-barcode-label .prod-footer-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .line-barcode-label .barcode-text {
        font-family: monospace, Courier, monospace;
        font-size: 6.5pt;
        font-weight: 900;
        color: #000000;
        letter-spacing: 0.5px;
      }
      .line-barcode-label .sku-po-tag {
        font-size: 5.5pt;
        color: #475569;
        font-weight: 700;
      }

      /* QR Styles for Thermal Roll */
      .qr-barcode-label .label-inner {
        display: flex;
        align-items: center;
        gap: 2mm;
        width: 100%;
        height: 100%;
      }
      .qr-barcode-label .qr-col {
        width: ${selectedPreset.height_mm * 0.8}mm;
        height: ${selectedPreset.height_mm * 0.8}mm;
        flex-shrink: 0;
      }
      .qr-barcode-label .qr-image {
        width: 100%;
        height: 100%;
        display: block;
      }
      .qr-barcode-label .info-col {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
        overflow: hidden;
      }
      .qr-barcode-label .brand {
        font-size: 5pt;
        font-weight: 900;
        color: #64748b;
        letter-spacing: 0.4px;
        line-height: 1;
      }
      .prod-name {
        font-size: 7.5pt;
        font-weight: 900;
        color: #000000;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .prod-sku {
        font-size: 6pt;
        font-weight: bold;
        color: #333333;
        font-family: monospace;
      }
      .barcode-num {
        font-size: 7pt;
        font-weight: 900;
        font-family: monospace;
        color: #000000;
        word-break: break-all;
        line-height: 1.1;
      }
      .footer-meta {
        font-size: 6pt;
        color: #444444;
        display: flex;
        justify-content: space-between;
      }

      @media print {
        .no-print-bar { display: none !important; }
        .label-box { border: none !important; margin: 0 !important; }
      }
    `;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Vetecura Stickers - ${poLabel}</title>
          <style>${styles}</style>
        </head>
        <body>
          <div class="no-print-bar">
            <div>
              <strong>Vetecura Barcode Stickers (${totalToPrint} Stickers)</strong>
              <div style="font-size: 11px; opacity: 0.85;">Format: ${is4x6 ? `4 × 6″ Sheet (10.16 × 15.24 cm) — ${perPage} Stickers (${cols} Columns × ${rows} Rows)` : `${selectedPreset.dimensions} Continuous Roll`} &bull; Ready to Print</div>
            </div>
            <button onclick="window.print()">🖨️ Click to Print Stickers</button>
          </div>
          ${contentHtml}
          <script>
            window.onload = function() {
              setTimeout(function() {
                window.print();
              }, 400);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();

    setPrintStatus(`✅ All ${totalToPrint} stickers ready! Print window opened.`);
  };

  // Industrial Printer ZPL Download
  const handleDownloadZPL = () => {
    const poLabel = selectedPoNumber !== "manual" ? selectedPoNumber : "PO-CUSTOM";
    const cleanPO = selectedPoNumber !== "manual" ? selectedPoNumber.replace(/[^A-Za-z0-9]/g, "") : "MANUAL";

    const itemsToPrint = (selectedPoNumber === "manual" || !currentPO)
      ? [{ productName: "Manual Item", sku: "CUSTOM", cleanSku: "CUSTOM", orderedQty: printQty }]
      : (selectedItemFilter === "all"
          ? resolvedItems
          : [resolvedItems[parseInt(selectedItemFilter, 10)] || resolvedItems[0]]);

    let zplBatchString = "";
    for (const item of itemsToPrint) {
      const qty = item.orderedQty || 1;
      for (let k = 1; k <= qty; k++) {
        const code = (selectedPoNumber === "manual")
          ? `${barcodeVal || "VET-MANUAL"}-${String(k).padStart(4, "0")}`
          : `VET-${cleanPO}-${item.cleanSku}-${String(k).padStart(4, "0")}`;

        zplBatchString += `^XA\n^PW${selectedPreset.width_mm * 8}\n^LL${selectedPreset.height_mm * 8}\n^FO20,20^BQN,2,4^FDMM,${code}^FS\n^FO120,20^A0N,22,22^FDVETECURA IMS^FS\n^FO120,48^A0N,20,20^FD${item.productName.slice(0, 20)}^FS\n^FO120,72^A0N,16,16^FDSKU: ${item.sku}^FS\n^FO120,94^A0N,16,16^FD${poLabel} (#${k}/${qty})^FS\n^FO120,116^A0N,16,16^FD${code}^FS\n^XZ\n\n`;
      }
    }

    const totalCount = itemsToPrint.reduce((acc, it) => acc + (it.orderedQty || 1), 0);
    const blob = new Blob([zplBatchString], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selectedPoNumber || "stickers"}_${totalCount}units.zpl`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setPrintStatus(`📥 Downloaded ${link.download} (Ready for Zebra/TSC printer)!`);
  };

  return (
    <div id="thermal-label-previewer" className="bg-white p-5 sm:p-7 rounded-3xl shadow-sm border border-slate-200/90 space-y-6">
      {/* ── TOP HEADER ── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-5">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2.5">
            <div className="p-2 bg-emerald-50 rounded-xl border border-emerald-200/70">
              <Printer className="w-5 h-5 text-emerald-600" />
            </div>
            <span>Print Product Barcode Labels</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Fast, easy-to-use sticker printing. Ready for 4×6″ sticker sheets with cut lines or thermal roll printers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-full border border-emerald-200">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Ready to Print (Works Offline)
          </span>
        </div>
      </div>

      {/* ── STEP 1: SELECT ORDER ── */}
      <div className="p-4 sm:p-5 bg-slate-50/80 rounded-2xl border border-slate-200 space-y-3">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
          <div className="flex-1 w-full md:w-auto">
            <div className="flex items-center gap-2 mb-1.5">
              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-black flex items-center justify-center">1</span>
              <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                Select Purchase Order
              </label>
            </div>
            <div className="w-full md:max-w-md">
              <CustomSelect
                value={selectedPoNumber}
                onChange={setSelectedPoNumber}
                options={[
                  ...availablePOs.map((po) => ({
                    value: po.po_number,
                    label: `${po.po_number} — ${po.supplier} (${po.expected_units} Items to Receive)`,
                  })),
                  { value: "manual", label: "✏️ Custom Manual Test Sticker" },
                ]}
              />
            </div>
          </div>

          {currentPO && (
            <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-2xs">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Supplier</span>
                <span className="text-xs font-black text-slate-900 truncate max-w-[160px] block">{currentPO.supplier}</span>
              </div>
              <div className="h-7 w-px bg-slate-200" />
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Items</span>
                <span className="text-xs font-black text-emerald-700 block">{currentPO.expected_units} Items</span>
              </div>
            </div>
          )}
        </div>

        {/* Multi-product filter pills if PO has multiple items */}
        {currentPO && resolvedItems.length > 1 && (
          <div className="pt-2 border-t border-slate-200/80">
            <span className="text-[11px] font-bold text-slate-500 block mb-2">
              Which product from this order do you want to print?
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedItemFilter("all");
                  const total = resolvedItems.reduce((acc, i) => acc + i.orderedQty, 0);
                  setPrintQty(total);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  selectedItemFilter === "all"
                    ? "border-emerald-600 bg-white text-emerald-950 font-black shadow-xs ring-2 ring-emerald-500/20"
                    : "border-slate-200 bg-white/70 hover:bg-white text-slate-700"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black">📦 All Products in Order</span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                    {resolvedItems.reduce((s, i) => s + i.orderedQty, 0)} Units
                  </span>
                </div>
              </button>

              {resolvedItems.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setSelectedItemFilter(String(idx));
                    setPrintQty(item.orderedQty);
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    selectedItemFilter === String(idx)
                      ? "border-emerald-600 bg-white text-emerald-950 font-black shadow-xs ring-2 ring-emerald-500/20"
                      : "border-slate-200 bg-white/70 hover:bg-white text-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black truncate">{item.productName}</span>
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 shrink-0">
                      {item.orderedQty} units
                    </span>
                  </div>
                  <p className="text-[10px] font-mono text-slate-500 mt-0.5 truncate">SKU: {item.sku}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── 2-COLUMN WORKSPACE: CONTROLS (LEFT) vs LIVE PREVIEW (RIGHT) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* LEFT COLUMN: Simple Step-by-Step Options */}
        <div className="space-y-5">
          {/* ── STEP 2: PAPER & STICKER FORMAT ── */}
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-black flex items-center justify-center">2</span>
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Choose Paper Format
                </label>
              </div>

              {/* 2 Simple Cards for Paper */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* 4x6 Sheet */}
                <button
                  type="button"
                  onClick={() => {
                    setPrintLayoutMode("sheet_4x6");
                    setPrintQty(sheet4x6Grid);
                  }}
                  className={`p-3.5 text-left rounded-2xl border transition-all cursor-pointer relative ${
                    printLayoutMode === "sheet_4x6"
                      ? "border-emerald-600 bg-emerald-50/70 font-bold text-emerald-950 shadow-2xs ring-2 ring-emerald-500/20"
                      : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`p-1.5 rounded-lg ${printLayoutMode === "sheet_4x6" ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600"}`}>
                        <LayoutGrid className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-xs font-black">4 × 6″ Sticker Sheet</p>
                        <p className="text-[10px] text-slate-500">10.16 × 15.24 cm ({sheet4x6Grid >= 15 ? "3 Columns" : "2 Columns"})</p>
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 text-[10px] text-slate-500 flex items-center gap-1 font-medium">
                    <Scissors className="w-3 h-3 text-slate-400" />
                    <span>Includes cut lines for manual scissors</span>
                  </div>
                </button>

                {/* Thermal Roll */}
                <button
                  type="button"
                  onClick={() => {
                    setPrintLayoutMode("thermal_roll");
                    setPrintQty(1);
                  }}
                  className={`p-3.5 text-left rounded-2xl border transition-all cursor-pointer ${
                    printLayoutMode === "thermal_roll"
                      ? "border-emerald-600 bg-emerald-50/70 font-bold text-emerald-950 shadow-2xs ring-2 ring-emerald-500/20"
                      : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div className={`p-1.5 rounded-lg ${printLayoutMode === "thermal_roll" ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600"}`}>
                      <Printer className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-black">Continuous Roll Printer</p>
                      <p className="text-[10px] text-slate-500">Single Label Roll</p>
                    </div>
                  </div>
                  <div className="mt-2 text-[10px] text-slate-500 font-medium">
                    <span>For Zebra, TSC, TVS desktop printers</span>
                  </div>
                </button>
              </div>

              {/* 4x6 Grid Sub-toggle */}
              {printLayoutMode === "sheet_4x6" && (
                <div className="mt-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Stickers per 4×6 Sheet:
                    </span>
                    <span className="text-[10px] text-slate-500 font-semibold">
                      {sheet4x6Grid >= 15 ? "3 Columns (30.5mm width)" : "2 Columns (46.5mm width)"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-white p-1 rounded-lg border border-slate-200">
                    <button
                      type="button"
                      onClick={() => {
                        setSheet4x6Grid(12);
                        setPrintQty(12);
                      }}
                      className={`px-2 py-1.5 text-[11px] font-black rounded-md transition-all cursor-pointer text-center ${
                        sheet4x6Grid === 12
                          ? "bg-emerald-600 text-white shadow-2xs"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                      }`}
                    >
                      12 (2 Cols × 6)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSheet4x6Grid(10);
                        setPrintQty(10);
                      }}
                      className={`px-2 py-1.5 text-[11px] font-black rounded-md transition-all cursor-pointer text-center ${
                        sheet4x6Grid === 10
                          ? "bg-emerald-600 text-white shadow-2xs"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                      }`}
                    >
                      10 (2 Cols × 5)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSheet4x6Grid(18);
                        setPrintQty(18);
                      }}
                      className={`px-2 py-1.5 text-[11px] font-black rounded-md transition-all cursor-pointer text-center ${
                        sheet4x6Grid === 18
                          ? "bg-emerald-600 text-white shadow-2xs"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                      }`}
                    >
                      18 (3 Cols × 6)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSheet4x6Grid(15);
                        setPrintQty(15);
                      }}
                      className={`px-2 py-1.5 text-[11px] font-black rounded-md transition-all cursor-pointer text-center ${
                        sheet4x6Grid === 15
                          ? "bg-emerald-600 text-white shadow-2xs"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                      }`}
                    >
                      15 (3 Cols × 5)
                    </button>
                  </div>
                  {sheet4x6Grid >= 15 && selectedPreset.symbology === "CODE128" && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-[10px] text-amber-900 font-semibold">
                      <span>3-Column (30.5mm) works best with QR Code for mobile camera scanning.</span>
                      <button
                        type="button"
                        onClick={() => setSelectedPreset(PRESETS[1])}
                        className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0 cursor-pointer"
                      >
                        Switch to QR
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticker Style Selection */}
            <div>
              <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-2">
                Sticker Style & Barcode Type
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PRESETS.map((preset) => {
                  const isSelected = selectedPreset.code === preset.code;
                  const isLineBarcode = preset.symbology === "CODE128";
                  return (
                    <button
                      key={preset.code}
                      onClick={() => handlePresetChange(preset)}
                      className={`p-3 text-left rounded-2xl border transition-all cursor-pointer relative ${
                        isSelected
                          ? "border-slate-900 bg-slate-900 text-white font-bold shadow-sm"
                          : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          {isLineBarcode ? (
                            <Barcode className={`w-4 h-4 ${isSelected ? "text-emerald-400" : "text-emerald-600"}`} />
                          ) : (
                            <QrCode className={`w-4 h-4 ${isSelected ? "text-emerald-400" : "text-slate-500"}`} />
                          )}
                          <p className="text-xs font-black">{preset.code}</p>
                        </div>
                        {isLineBarcode && (
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${isSelected ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30" : "bg-emerald-50 text-emerald-700 border border-emerald-200"}`}>
                            ★ Supermarket
                          </span>
                        )}
                      </div>
                      <p className={`text-[10px] mt-1 ${isSelected ? "text-slate-300" : "text-slate-400"}`}>
                        {preset.dimensions} {isLineBarcode ? "• Standard Code 128" : "• 2D Matrix"}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sample Barcode preview box */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Sample Barcode Number
                </label>
                <span className="text-[10px] text-slate-400">Unit 1 Preview</span>
              </div>
              <input
                type="text"
                value={barcodeVal}
                onChange={(e) => setBarcodeVal(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs font-mono font-semibold rounded-xl border border-slate-200 bg-slate-50 outline-none focus:bg-white focus:border-slate-900"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Each physical unit will automatically be numbered in order (#1, #2, #3...).
              </p>
            </div>
          </div>

          {/* ── STEP 3: QUANTITY & PRINT ACTIONS ── */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex items-center gap-2 mb-1">
              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-black flex items-center justify-center">3</span>
              <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                How Many Stickers to Print?
              </label>
            </div>

            {currentPO && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setPrintQty(printLayoutMode === "sheet_4x6" ? sheet4x6Grid : 12)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 border border-slate-200 cursor-pointer shadow-2xs"
                >
                  📄 1 Sheet ({printLayoutMode === "sheet_4x6" ? `${sheet4x6Grid} stickers` : "12 stickers"})
                </button>
                <button
                  type="button"
                  onClick={() => setPrintQty(currentPO.expected_units || 12)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 border border-emerald-200 cursor-pointer shadow-2xs"
                >
                  📦 Entire Order ({currentPO.expected_units || 12} stickers)
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max={5000}
                value={printQty || ""}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setPrintQty(isNaN(val) ? 1 : Math.max(1, val));
                }}
                className="w-full px-4 py-2.5 text-sm font-black rounded-xl border border-slate-200 bg-white outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 shadow-2xs"
              />
              <span className="text-xs font-bold text-slate-500 shrink-0">Stickers</span>
            </div>

            {/* Print Buttons */}
            <div className="pt-2 space-y-2">
              <button
                onClick={() => handleRealPhysicalPrint(false)}
                className="flex items-center justify-center gap-2.5 w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black rounded-2xl shadow-md transition-all hover:scale-[1.01] cursor-pointer"
              >
                <Printer className="w-4 h-4 text-white" />
                <span>
                  🖨️ Print {printQty} Stickers Now ({selectedItemFilter === "all" ? "All Items" : activePreviewItem.productName})
                </span>
              </button>

              {currentPO && resolvedItems.length > 1 && selectedItemFilter !== "all" && (
                <button
                  onClick={() => handleRealPhysicalPrint(true)}
                  className="flex items-center justify-center gap-2 w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-2xl shadow-xs transition-all cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Print All {resolvedItems.reduce((s, i) => s + i.orderedQty, 0)} Stickers for All Items in Order</span>
                </button>
              )}
            </div>

            {printStatus && (
              <div className="p-3 text-xs font-bold rounded-xl bg-emerald-100/70 text-emerald-900 border border-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{printStatus}</span>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Live Visual Preview & Collapsible Advanced Options */}
        <div className="space-y-4">
          {/* Live Preview Card */}
          <div className="p-4 sm:p-5 rounded-3xl bg-slate-900 text-white space-y-3.5 shadow-sm">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2.5">
              <span className="text-xs font-bold text-emerald-400 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Live Sticker Preview</span>
              </span>
              <span className="text-[10px] text-slate-300 font-mono bg-slate-800 px-2 py-0.5 rounded">
                {printLayoutMode === "sheet_4x6"
                  ? `${sheet4x6Grid >= 15 ? "30.5" : "46.5"} × ${sheet4x6Grid === 10 || sheet4x6Grid === 15 ? "28.2" : "23.3"} mm (${sheet4x6Grid >= 15 ? "3 Cols" : "2 Cols"})`
                  : selectedPreset.dimensions}
              </span>
            </div>

            {/* Visual Sticker Mockup */}
            <div className="bg-white text-slate-900 p-4 rounded-2xl border border-slate-300 shadow-inner flex items-center justify-between font-sans">
              {selectedPreset.symbology === "QR" ? (
                <div className="flex items-center gap-3.5 w-full">
                  <div className="h-20 w-20 bg-white p-1 rounded-lg border border-slate-200 shadow-2xs flex items-center justify-center shrink-0">
                    {previewQrDataUrl ? (
                      <img
                        src={previewQrDataUrl}
                        alt="QR Code"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="text-[10px] text-slate-400">Loading...</div>
                    )}
                  </div>
                  <div className="flex-1 overflow-hidden space-y-1">
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">VETECURA IMS</p>
                    <p className="text-sm font-black text-slate-900 leading-tight truncate">
                      {activePreviewItem?.productName || "Inventory Item"}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-mono font-bold bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded border border-emerald-200">
                        SKU: {activePreviewItem?.sku || "GEN"}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500">
                        {selectedPoNumber !== "manual" ? selectedPoNumber : "SAMPLE-ORDER"}
                      </span>
                    </div>
                    <p className="text-[10px] font-black text-slate-900 font-mono bg-slate-100 px-1.5 py-0.5 rounded truncate">
                      {barcodeVal}
                    </p>
                    <div className="flex items-center justify-between text-[9px] text-slate-500 pt-0.5">
                      <span>{currentPO ? currentPO.supplier : "PharmaCare"}</span>
                      <span className="font-bold text-emerald-700">Unit {previewUnitNumber} of {activePreviewItem?.orderedQty || 1}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="w-full space-y-2 p-1 bg-white rounded-lg text-center">
                  <div className="flex items-center justify-between text-[11px] font-black text-slate-900 border-b border-slate-100 pb-1.5">
                    <span className="truncate max-w-[200px]">{activePreviewItem?.productName || "Inventory Item"}</span>
                    <span className="text-emerald-700 font-mono text-[10px] bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 shrink-0">
                      #{previewUnitNumber}/{activePreviewItem?.orderedQty || 1}
                    </span>
                  </div>
                  <div
                    className="w-full h-14 px-2 flex items-center justify-center [&>svg]:w-full [&>svg]:h-full [&>svg]:max-h-14 overflow-hidden"
                    dangerouslySetInnerHTML={{
                      __html: generateCode128Svg(barcodeVal || "VET-SAMPLE-0001", 52),
                    }}
                  />
                  <div className="flex items-center justify-between text-[11px] font-mono font-bold text-slate-900 border-t border-slate-100 pt-1.5">
                    <span className="tracking-wider">{barcodeVal}</span>
                    <span className="text-[10px] text-slate-500 font-sans">SKU: {activePreviewItem?.sku || "GEN"}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Interactive Unit Test-Scan Navigator */}
            <div className="flex items-center justify-between bg-slate-900/95 border border-slate-800 px-3 py-2 rounded-xl text-xs">
              <span className="text-slate-300 font-semibold text-[11px]">Test-Scan Any Unit:</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewUnitNumber((prev) => Math.max(1, prev - 1))}
                  disabled={previewUnitNumber <= 1}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-slate-600 disabled:opacity-30 disabled:cursor-not-allowed text-white text-[11px] font-bold cursor-pointer transition-colors"
                >
                  ◀ Prev
                </button>
                <span className="font-mono font-bold text-emerald-400 text-xs px-1 min-w-[75px] text-center">
                  #{previewUnitNumber} of {activePreviewItem?.orderedQty || 1}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewUnitNumber((prev) => Math.min(activePreviewItem?.orderedQty || 500, prev + 1))}
                  disabled={previewUnitNumber >= (activePreviewItem?.orderedQty || 500)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-slate-600 disabled:opacity-30 disabled:cursor-not-allowed text-white text-[11px] font-bold cursor-pointer transition-colors"
                >
                  Next ▶
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 text-center">
              💡 Every printed sticker will have its own unique sequence number and razor-sharp barcode lines.
            </p>
          </div>

          {/* Collapsible Advanced Section for Technicians only */}
          <details className="group p-4 bg-slate-50 rounded-2xl border border-slate-200 transition-all text-slate-700">
            <summary className="flex items-center justify-between cursor-pointer list-none text-xs font-bold text-slate-600 select-none">
              <span className="flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                <span>Advanced: Zebra / TSC Direct Code (.ZPL)</span>
              </span>
              <ChevronDown className="w-4 h-4 text-slate-400 group-open:rotate-180 transition-transform" />
            </summary>
            <div className="pt-3 space-y-2.5">
              <p className="text-[11px] text-slate-500">
                You do not need this for normal printing. This raw code is only used if an IT technician configures a direct Zebra/TSC print server.
              </p>
              <pre className="p-3 bg-slate-950 text-emerald-400 text-[10px] font-mono rounded-xl overflow-x-auto border border-slate-800 max-h-32">
                {selectedPreset.zplTemplate.replace(selectedPreset.defaultText, barcodeVal)}
              </pre>
              <button
                type="button"
                onClick={handleDownloadZPL}
                className="flex items-center justify-center gap-2 w-full py-2 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold rounded-xl border border-slate-200 transition-all cursor-pointer shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-slate-600" />
                <span>📥 Download File for Industrial Printers (.ZPL)</span>
              </button>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
