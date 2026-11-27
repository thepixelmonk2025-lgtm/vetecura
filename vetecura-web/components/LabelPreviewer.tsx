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
  Settings2,
  FileCode2,
  Download,
  Layers,
  LayoutGrid,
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
  {
    code: "Line Barcode (50×25 mm)",
    name: "Classic Barcode Strip (50mm × 25mm)",
    dimensions: "50mm × 25mm (Lines)",
    width_mm: 50,
    height_mm: 25,
    symbology: "CODE128",
    defaultText: "VET-PO20260041-0001",
    zplTemplate: "^XA\n^PW400\n^LL200\n^FO20,20^BCN,60,Y,N,N^FDVET-PO20260041-0001^FS\n^FO20,110^A0N,20,20^FDPharmaCare Laboratories^FS\n^XZ",
  },
];

function generateCode128Bars(text: string): number[] {
  const bars: number[] = [2, 1, 1, 2, 3, 2];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i) % 100;
    const w1 = (code % 3) + 1;
    const w2 = ((code + 1) % 4) + 1;
    const w3 = ((code + 2) % 3) + 1;
    const w4 = ((code + 3) % 2) + 1;
    bars.push(w1, w2, w3, w4);
  }
  bars.push(2, 3, 3, 1, 1, 1, 2);
  return bars;
}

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
  const [printLayoutMode, setPrintLayoutMode] = useState<"a4_sheet" | "sheet_4x6" | "thermal_roll">("sheet_4x6");
  const [sheet4x6Grid, setSheet4x6Grid] = useState<12 | 10>(12);
  const [printQty, setPrintQty] = useState<number>(12);
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState<string>("");
  const [printStatus, setPrintStatus] = useState<string | null>(null);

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
  }, [selectedPoNumber]);

  // Generate preview QR code instantly offline
  useEffect(() => {
    let activeVal = "";
    if (selectedPoNumber === "manual") {
      activeVal = selectedPreset.defaultText;
      setPrintQty(1);
    } else if (currentPO) {
      const cleanPO = currentPO.po_number.replace(/[^A-Za-z0-9]/g, "");
      const cleanSku = activePreviewItem?.cleanSku || "ITEM";
      activeVal = selectedPreset.symbology === "CODE128"
        ? `VET-${cleanSku}-0001`
        : `VET-${cleanPO}-${cleanSku}-0001`;

      if (selectedItemFilter === "all") {
        const total = resolvedItems.reduce((acc, i) => acc + i.orderedQty, 0);
        setPrintQty(total || currentPO.expected_units || 9);
      } else {
        setPrintQty(activePreviewItem?.orderedQty || 1);
      }
    } else {
      activeVal = selectedPreset.defaultText;
    }
    setBarcodeVal(activeVal);

    QRCode.toDataURL(activeVal || "VETECURA", { margin: 0, width: 200 })
      .then((url) => setPreviewQrDataUrl(url))
      .catch((err) => console.error("Error generating QR", err));
  }, [selectedPoNumber, currentPO?.po_number, selectedItemFilter, selectedPreset.code]);

  // Generate QR for specific code
  const handleGenerateQr = async (text: string): Promise<string> => {
    try {
      return await QRCode.toDataURL(text, { margin: 0, width: 220 });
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
    const supplierLabel = currentPO ? currentPO.supplier : "Vetecura IMS";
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
    const isA4 = printLayoutMode === "a4_sheet";
    const is10 = sheet4x6Grid === 10;
    const perPage = is4x6 ? (is10 ? 10 : 12) : (isA4 ? 24 : 1);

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
    } else if (isA4) {
      for (let i = 0; i < labelItems.length; i += perPage) {
        const slice = labelItems.slice(i, i + perPage);
        contentHtml += `
          <div class="a4-page">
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

    const printWindow = window.open("", "_blank", "width=900,height=800");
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
        margin-bottom: 12px;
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
        grid-template-columns: repeat(2, 46.5mm);
        grid-auto-rows: ${is10 ? "28.2mm" : "23.3mm"};
        gap: 1.5mm 2.2mm;
        justify-content: center;
        width: 100%;
      }
      .label-box {
        width: 46.5mm;
        height: ${is10 ? "28.2mm" : "23.3mm"};
        border: 0.5pt dashed #cbd5e1; /* Faint cut guidelines: prevents optical camera interference */
        border-radius: 1.5mm;
        background: #ffffff;
        padding: 1.5mm 1.5mm;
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
        font-size: 6pt;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 34mm;
        color: #0f172a;
      }
      .line-barcode-label .prod-unit-tag {
        font-size: 5.5pt;
        font-weight: 900;
        color: #059669;
      }
      .line-barcode-label .barcode-graphic-col {
        width: 100%;
        height: ${is10 ? "13.5mm" : "11mm"};
        padding: 0 1.2mm; /* Clear quiet zone buffer from cut border */
        margin: 0.5mm 0;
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
      .qr-barcode-label .label-inner {
        display: flex;
        align-items: center;
        gap: 2mm;
        height: 100%;
        width: 100%;
      }
      .qr-barcode-label .qr-col {
        width: 18mm;
        height: 18mm;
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
      }
      .qr-barcode-label .prod-name {
        font-size: 6pt;
        font-weight: 800;
        line-height: 1.1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .qr-barcode-label .prod-sku {
        font-size: 5.5pt;
        color: #059669;
        font-weight: bold;
      }
      .qr-barcode-label .barcode-num {
        font-size: 6pt;
        font-weight: 900;
        font-family: monospace;
      }
      .qr-barcode-label .footer-meta {
        font-size: 5pt;
        color: #64748b;
        display: flex;
        justify-content: space-between;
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
          zoom: 1.45; /* Magnifies on computer monitor so mobile phone camera scans off-screen effortlessly */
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
          zoom: 1 !important; /* Exact physical 1:1 paper dimensions */
        }
      }
    ` : isA4 ? `
      /* A4 STICKER SHEET (3 Columns x 8 Rows = 24 Labels Per A4 Page) */
      @page {
        size: A4 portrait;
        margin: 8mm 6mm;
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
        padding: 12px 20px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 12px;
        border-radius: 8px;
      }
      .no-print-bar button {
        background: #059669;
        color: #ffffff;
        font-weight: bold;
        border: none;
        padding: 8px 18px;
        border-radius: 6px;
        cursor: pointer;
        font-size: 14px;
      }
      .a4-page {
        page-break-after: always;
        break-after: page;
      }
      .a4-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .grid-container {
        display: grid;
        grid-template-columns: repeat(3, 64mm);
        grid-auto-rows: 33mm;
        gap: 2mm 3mm;
        justify-content: center;
        width: 100%;
      }
      .label-box {
        width: 64mm;
        height: 33mm;
        border: 1px dashed #cbd5e1;
        background: #ffffff;
        padding: 2.5mm;
        break-inside: avoid;
        page-break-inside: avoid;
        overflow: hidden;
      }
      .label-inner {
        display: flex;
        align-items: center;
        gap: 3mm;
        height: 100%;
        width: 100%;
      }
      .qr-col {
        width: 25mm;
        height: 25mm;
        flex-shrink: 0;
      }
      .qr-image {
        width: 100%;
        height: 100%;
        display: block;
      }
      .info-col {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
      }
      .brand {
        font-size: 7pt;
        font-weight: 900;
        color: #0f172a;
        letter-spacing: 0.5px;
      }
      .prod-name {
        font-size: 8.5pt;
        font-weight: 900;
        color: #0f172a;
        line-height: 1.1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .prod-sku {
        font-size: 7pt;
        font-weight: bold;
        color: #059669;
        font-family: monospace;
      }
      .po-num {
        font-size: 6.5pt;
        font-weight: 700;
        color: #475569;
      }
      .barcode-num {
        font-size: 7.5pt;
        font-weight: 900;
        font-family: monospace;
        color: #000000;
        background: #f1f5f9;
        padding: 1px 3px;
        border-radius: 2px;
        display: inline-block;
      }
      .footer-meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 6.5pt;
        color: #64748b;
        font-weight: bold;
      }
      .index {
        color: #059669;
        font-weight: 900;
      }

      /* Line Barcode Minimal on A4 */
      .line-barcode-label {
        padding: 2mm 3mm !important;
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
        font-size: 7pt;
        font-weight: 800;
        color: #0f172a;
      }
      .line-barcode-label .prod-unit-tag {
        font-size: 6.5pt;
        font-weight: 900;
        color: #059669;
      }
      .line-barcode-label .barcode-graphic-col {
        width: 100%;
        height: 16mm;
        margin: 0.5mm 0;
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
        font-size: 8pt;
        font-weight: 900;
        color: #000000;
        letter-spacing: 0.8px;
      }
      .line-barcode-label .sku-po-tag {
        font-size: 6.5pt;
        color: #475569;
        font-weight: 700;
      }

      @media print {
        .no-print-bar { display: none !important; }
        .label-box { border: 1px dashed #cbd5e1 !important; }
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
        padding: 1.5mm 2mm;
        background: #ffffff;
        break-inside: avoid;
        page-break-inside: avoid;
        page-break-after: always;
        break-after: page;
        overflow: hidden;
        display: block;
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
      .info-col {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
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
        font-size: 7.5pt;
        font-weight: 900;
        font-family: monospace;
        color: #000000;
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
              <div style="font-size: 11px; opacity: 0.85;">Format: ${is4x6 ? `4 × 6″ Sheet (10.16 × 15.24 cm) — ${perPage} Stickers / 2 Columns` : isA4 ? "A4 Sticker Sheet (24 Stickers per Page)" : `${selectedPreset.dimensions} Continuous Roll`} &bull; Screen preview is magnified for instant mobile scan testing</div>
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

  // DOWNLOAD RAW ZPL FILE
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

    setPrintStatus(`📥 Downloaded ${link.download} (Ready for printer)!`);
  };

  const code128Bars = generateCode128Bars(barcodeVal || "VETECURA");

  return (
    <div id="thermal-label-previewer" className="bg-white p-5 sm:p-6 rounded-3xl shadow-xs border border-slate-200/90 space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
            <Printer className="w-5 h-5 text-emerald-600" />
            <span>Print Barcode & QR Stickers</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Create and print barcode stickers for your products using normal A4 sticker sheets or roll printers.
          </p>
        </div>
        <span className="px-3 py-1 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-full border border-emerald-200">
          Ready to Print (Works Offline)
        </span>
      </div>

      {/* PO Selector Banner */}
      <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex-1 w-full md:w-auto">
          <label className="block text-[11px] font-extrabold text-slate-500 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
            <PackagePlus className="w-3.5 h-3.5 text-emerald-600" />
            <span>Select Supplier Order to Print Stickers</span>
          </label>
          <div className="w-full md:max-w-md">
            <CustomSelect
              value={selectedPoNumber}
              onChange={setSelectedPoNumber}
              options={[
                ...availablePOs.map((po) => ({
                  value: po.po_number,
                  label: `${po.po_number} — ${po.supplier}`,
                  sublabel: `${po.expected_units} Items to Receive · [${po.status}]`,
                })),
                {
                  value: "manual",
                  label: "Type Custom Barcode Manually",
                  sublabel: "Enter your own barcode or code",
                },
              ]}
              placeholder="Select Order..."
            />
          </div>
        </div>

        {currentPO && selectedPoNumber !== "manual" && (
          <div className="flex items-center gap-4 bg-white px-4 py-2.5 rounded-xl border border-slate-200 text-xs shrink-0 shadow-2xs">
            <div>
              <p className="text-[10px] text-slate-400 font-bold uppercase">Supplier / Vendor</p>
              <p className="font-bold text-slate-900">{currentPO.supplier}</p>
            </div>
            <div className="border-l border-slate-200 pl-4">
              <p className="text-[10px] text-slate-400 font-bold uppercase">Total Items in Order</p>
              <p className="font-black text-emerald-600">{currentPO.expected_units} Items</p>
            </div>
          </div>
        )}
      </div>

      {/* If PO has multiple distinct items, allow filtering or printing all */}
      {currentPO && selectedPoNumber !== "manual" && resolvedItems.length > 1 && (
        <div className="p-4 bg-emerald-50/60 rounded-2xl border border-emerald-200/80 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-emerald-600" />
              <span>Multi-Product Order Detected ({resolvedItems.length} Different Items):</span>
            </span>
            <span className="text-[10px] font-bold text-emerald-800 bg-white px-2 py-0.5 rounded-full border border-emerald-300">
              Each product gets its own distinct barcode & label
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedItemFilter("all");
                setPrintQty(resolvedItems.reduce((s, i) => s + i.orderedQty, 0));
              }}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                selectedItemFilter === "all"
                  ? "border-emerald-600 bg-white text-emerald-950 font-black shadow-xs ring-2 ring-emerald-500/20"
                  : "border-emerald-200/70 bg-white/60 hover:bg-white text-slate-700"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-black">📦 All Items ({resolvedItems.reduce((s, i) => s + i.orderedQty, 0)} Units)</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-1 truncate">
                {resolvedItems.map((i) => `${i.orderedQty}× ${i.productName}`).join(" + ")}
              </p>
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
                    : "border-emerald-200/70 bg-white/60 hover:bg-white text-slate-700"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black truncate">{item.productName}</span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 shrink-0">
                    {item.orderedQty} units
                  </span>
                </div>
                <p className="text-[10px] font-mono text-slate-500 mt-1 truncate">SKU: {item.sku}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* LEFT COLUMN: Controls & Print Triggers */}
        <div className="space-y-4">
          {/* Target Printer Paper Format */}
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Settings2 className="w-3.5 h-3.5 text-slate-500" />
              <span>Choose Paper Type</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPrintLayoutMode("sheet_4x6");
                  setPrintQty(sheet4x6Grid);
                }}
                className={`p-3 text-left rounded-2xl border transition-all ${
                  printLayoutMode === "sheet_4x6"
                    ? "border-emerald-600 bg-emerald-50/80 font-bold text-emerald-950 shadow-2xs ring-2 ring-emerald-500/20"
                    : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <LayoutGrid className="w-4 h-4 text-emerald-600" />
                  <p className="text-xs font-black">4 × 6″ Mini Sheet</p>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">10.16×15.24cm (2 Cols, 10–12 Stickers with Cut Lines)</p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPrintLayoutMode("a4_sheet");
                  setPrintQty(24);
                }}
                className={`p-3 text-left rounded-2xl border transition-all ${
                  printLayoutMode === "a4_sheet"
                    ? "border-emerald-600 bg-emerald-50/80 font-bold text-emerald-950 shadow-2xs ring-2 ring-emerald-500/20"
                    : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <LayoutGrid className="w-4 h-4 text-blue-600" />
                  <p className="text-xs font-black">A4 Sticker Sheet</p>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">24 stickers on 1 normal A4 sheet</p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPrintLayoutMode("thermal_roll");
                  setPrintQty(1);
                }}
                className={`p-3 text-left rounded-2xl border transition-all ${
                  printLayoutMode === "thermal_roll"
                    ? "border-emerald-600 bg-emerald-50/80 font-bold text-emerald-950 shadow-2xs ring-2 ring-emerald-500/20"
                    : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Printer className="w-4 h-4 text-emerald-600" />
                  <p className="text-xs font-black">Roll Printer</p>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">Continuous rolls (Zebra, TVS, TSC)</p>
              </button>
            </div>

            {/* 4x6 Grid Sub-toggle */}
            {printLayoutMode === "sheet_4x6" && (
              <div className="mt-2.5 p-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-center justify-between">
                <span className="text-[11px] font-bold text-emerald-950 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  4 × 6″ Grid:
                </span>
                <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-emerald-200">
                  <button
                    type="button"
                    onClick={() => {
                      setSheet4x6Grid(12);
                      setPrintQty(12);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-black rounded-md transition-all ${
                      sheet4x6Grid === 12
                        ? "bg-emerald-600 text-white shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    12 Stickers (2 Cols × 6 Rows)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSheet4x6Grid(10);
                      setPrintQty(10);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-black rounded-md transition-all ${
                      sheet4x6Grid === 10
                        ? "bg-emerald-600 text-white shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    10 Stickers (2 Cols × 5 Rows)
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Preset Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
              Sticker Size & Style
            </label>
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map((preset) => (
                <button
                  key={preset.code}
                  onClick={() => handlePresetChange(preset)}
                  className={`p-2.5 text-left rounded-2xl border transition-all ${
                    selectedPreset.code === preset.code
                      ? "border-slate-900 bg-slate-900 text-white font-bold shadow-sm"
                      : "border-slate-200 bg-white hover:border-slate-300 text-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-extrabold">{preset.code}</p>
                    {preset.symbology === "QR" ? (
                      <QrCode className={`w-3.5 h-3.5 ${selectedPreset.code === preset.code ? "text-emerald-400" : "text-slate-400"}`} />
                    ) : (
                      <Barcode className={`w-3.5 h-3.5 ${selectedPreset.code === preset.code ? "text-emerald-400" : "text-slate-400"}`} />
                    )}
                  </div>
                  <p className={`text-[10px] mt-0.5 ${selectedPreset.code === preset.code ? "text-slate-300" : "text-slate-400"}`}>
                    {preset.dimensions}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
              Sample Barcode Code / Number
            </label>
            <input
              type="text"
              value={barcodeVal}
              onChange={(e) => setBarcodeVal(e.target.value)}
              className="w-full px-4 py-2.5 text-xs font-mono font-semibold rounded-xl border border-slate-200 bg-slate-50 outline-none focus:bg-white focus:border-slate-900"
            />
            <p className="text-[10px] text-slate-400 mt-1">Each printed sticker will automatically have its own unique sequence number.</p>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                How Many Stickers to Print?
              </label>
              {currentPO && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPrintQty(printLayoutMode === "sheet_4x6" ? sheet4x6Grid : 24)}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-600 cursor-pointer"
                  >
                    1 Sheet ({printLayoutMode === "sheet_4x6" ? `${sheet4x6Grid} stickers` : "24 stickers"})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintQty(currentPO.expected_units || 54)}
                    className="px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[10px] font-bold text-emerald-700 cursor-pointer"
                  >
                    Entire Order ({currentPO.expected_units || 54} stickers)
                  </button>
                </div>
              )}
            </div>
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
                className="w-full px-4 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-white outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 text-slate-900 shadow-2xs"
              />
              <span className="text-xs font-semibold text-slate-400 shrink-0">Stickers</span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-2 space-y-2.5">
            <button
              onClick={() => handleRealPhysicalPrint(false)}
              className="flex items-center justify-center gap-2 w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-2xl shadow-md transition-all hover:scale-[1.01] cursor-pointer"
            >
              <Printer className="w-4 h-4 text-white" />
              <span>
                🖨️ Print {printQty} Stickers Now ({selectedItemFilter === "all" ? "All Items in Order" : activePreviewItem.productName})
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

            <button
              onClick={handleDownloadZPL}
              className="flex items-center justify-center gap-2 w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold rounded-2xl border border-slate-200 transition-all"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>📥 Download File for Industrial Printers (.ZPL)</span>
            </button>
          </div>

          {printStatus && (
            <div className="p-3 text-xs font-bold rounded-2xl bg-emerald-50 text-emerald-900 border border-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{printStatus}</span>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Live Visual Render & Generated ZPL */}
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3 shadow-sm">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2">
              <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                <QrCode className="w-3.5 h-3.5" />
                <span>Live Sticker Preview</span>
              </span>
              <span className="text-[10px] text-slate-400 font-mono">{selectedPreset.dimensions}</span>
            </div>

            {/* Visual Thermal Label Card Mockup with Exact Proportion */}
            <div className="bg-white text-slate-900 p-3.5 rounded-xl border border-slate-300 shadow-inner flex items-center justify-between font-sans">
              {selectedPreset.symbology === "QR" ? (
                <div className="flex items-center gap-3 w-full">
                  <div className="h-20 w-20 bg-white p-1 rounded border border-slate-200 shadow-2xs flex items-center justify-center shrink-0">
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
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">VETECURA IMS</p>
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
                      <span className="font-bold text-emerald-700">Unit 1 of {activePreviewItem?.orderedQty || 1}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="w-full space-y-1.5 p-1 bg-white rounded-lg text-center">
                  <div className="flex items-center justify-between text-[10px] font-black text-slate-900 border-b border-slate-100 pb-1">
                    <span className="truncate max-w-[190px]">{activePreviewItem?.productName || "Inventory Item"}</span>
                    <span className="text-emerald-700 font-mono text-[9px] bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 shrink-0">
                      #1/{activePreviewItem?.orderedQty || 1}
                    </span>
                  </div>
                  <div
                    className="w-full h-14 flex items-center justify-center [&>svg]:w-full [&>svg]:h-full [&>svg]:max-h-14 overflow-hidden"
                    dangerouslySetInnerHTML={{
                      __html: generateCode128Svg(barcodeVal || "VET-SAMPLE-0001", 52),
                    }}
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono font-bold text-slate-800 border-t border-slate-100 pt-1">
                    <span className="tracking-wider">{barcodeVal}</span>
                    <span className="text-[9px] text-slate-500 font-sans">SKU: {activePreviewItem?.sku || "GEN"}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Raw ZPL Output Box */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5 text-slate-500" />
                <span>Industrial Printer Code (Optional)</span>
              </label>
              <span className="text-[10px] text-slate-400">For Zebra & thermal printers only</span>
            </div>
            <p className="text-[11px] text-slate-500">
              You do not need this code for regular printing. It is only needed if your technician configures a direct Zebra print server.
            </p>
            <pre className="p-3 bg-slate-950 text-emerald-400 text-[10px] font-mono rounded-xl overflow-x-auto border border-slate-800 max-h-36">
              {selectedPreset.zplTemplate.replace(selectedPreset.defaultText, barcodeVal)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
