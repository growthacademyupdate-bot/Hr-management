"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/store";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  TaxInvoiceDocument,
  computeTaxInvoice,
  formatInvoiceNumber,
  type TaxInvoiceFormState,
  type TaxInvoiceItemInput,
} from "@/components/tax-invoice/TaxInvoiceDocument";
import { Download, Eye, FileText, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";

const PDF_PAGE_HEIGHT_PX = 1122;

function createEmptyItem(includeGst: boolean): TaxInvoiceItemInput {
  return {
    description: "",
    hsnSac: "",
    amount: "",
    cgstPercent: includeGst ? "9" : "0",
    sgstPercent: includeGst ? "9" : "0",
  };
}

function createInitialForm(): TaxInvoiceFormState {
  return {
    customerName: "",
    companyName: "",
    mobileNumber: "",
    address: "",
    gstin: "",
    invoiceNumber: "",
    invoiceDate: new Date().toISOString().slice(0, 10),
    placeOfSupply: "Pune",
    includeGst: true,
    igstPercent: "0",
    items: [createEmptyItem(true)],
    totalDealAmount: "",
    advanceAmount: "",
  };
}

export default function TaxInvoiceGeneratorPage() {
  const user = useAuth();
  const pdfRef = useRef<HTMLDivElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  const [form, setForm] = useState<TaxInvoiceFormState>(createInitialForm);
  const [dealSynced, setDealSynced] = useState(true);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [previewLayout, setPreviewLayout] = useState({ width: 793, height: 1122, scale: 1 });

  const computed = useMemo(() => computeTaxInvoice(form, dealSynced), [form, dealSynced]);

  useEffect(() => {
    if (!isPreviewOpen) return;

    let frame = 0;
    const updatePreviewLayout = () => {
      const page = previewContainerRef.current?.querySelector<HTMLElement>(".tax-invoice-document");
      if (!page) return;
      const availableWidth = previewContainerRef.current?.clientWidth ?? window.innerWidth - 64;
      const scale = Math.min(1, Math.max(0.3, (availableWidth - 16) / page.offsetWidth));
      setPreviewLayout({
        width: page.offsetWidth * scale,
        height: page.scrollHeight * scale,
        scale,
      });
    };

    const scheduleLayout = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updatePreviewLayout);
    };

    scheduleLayout();
    window.addEventListener("resize", scheduleLayout);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", scheduleLayout);
    };
  }, [computed, form, isPreviewOpen]);

  if (user === undefined) {
    return (
      <div className="flex min-h-[300px] items-center justify-center text-sm text-muted-foreground">
        Loading...
      </div>
    );
  }

  if (!user || (user.role !== "admin" && user.role !== "hr")) {
    return <div className="p-8 text-center text-muted-foreground">Access Denied</div>;
  }

  const updateField = <K extends keyof TaxInvoiceFormState>(
    key: K,
    value: TaxInvoiceFormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const toggleIncludeGst = (checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      includeGst: checked,
      items: prev.items.map((item) => ({
        ...item,
        cgstPercent: checked
          ? item.cgstPercent === "0" || !item.cgstPercent
            ? "9"
            : item.cgstPercent
          : "0",
        sgstPercent: checked
          ? item.sgstPercent === "0" || !item.sgstPercent
            ? "9"
            : item.sgstPercent
          : "0",
      })),
    }));
  };

  const updateItem = (index: number, field: keyof TaxInvoiceItemInput, value: string) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    }));
  };

  const addItem = () => {
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, createEmptyItem(prev.includeGst)],
    }));
  };

  const removeItem = (index: number) => {
    if (form.items.length <= 1) {
      toast.error("At least one item is required.");
      return;
    }
    setForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, idx) => idx !== index),
    }));
  };

  const resetForm = () => {
    setForm(createInitialForm());
    setDealSynced(true);
    toast.success("Form cleared.");
  };

  const validateForm = (): boolean => {
    if (!form.customerName.trim()) {
      toast.error("Please enter Customer Name.");
      return false;
    }
    if (!form.mobileNumber.trim()) {
      toast.error("Please enter Mobile Number.");
      return false;
    }
    if (!form.address.trim()) {
      toast.error("Please enter Address.");
      return false;
    }
    if (!form.invoiceNumber.trim()) {
      toast.error("Please enter Invoice Number.");
      return false;
    }
    if (!form.invoiceDate) {
      toast.error("Please select Invoice Date.");
      return false;
    }
    if (!form.placeOfSupply.trim()) {
      toast.error("Please enter Place of Supply.");
      return false;
    }
    const invalidItem = form.items.find(
      (item) =>
        !item.description.trim() || Number(item.amount) <= 0 || Number.isNaN(Number(item.amount)),
    );
    if (invalidItem) {
      toast.error("Each item must have a Description and an Amount greater than 0.");
      return false;
    }
    return true;
  };

  const handleOpenPreview = () => {
    if (!validateForm()) return;
    setIsPreviewOpen(true);
  };

  const handleDownloadPdf = async () => {
    if (!validateForm()) return;
    if (!pdfRef.current) {
      toast.error("Invoice document is not ready. Please try again.");
      return;
    }

    const invoiceEl = pdfRef.current.querySelector<HTMLElement>(".tax-invoice-document");
    if (!invoiceEl) {
      toast.error("Invoice layout is not ready. Please try again.");
      return;
    }

    setIsDownloading(true);
    try {
      const contentHeight = invoiceEl.scrollHeight;
      if (contentHeight > PDF_PAGE_HEIGHT_PX && contentHeight <= 1320) {
        const scale = PDF_PAGE_HEIGHT_PX / contentHeight;
        invoiceEl.style.transform = `scale(${scale})`;
        invoiceEl.style.transformOrigin = "top center";
      }

      const safeNo = form.invoiceNumber.trim().replace(/[^a-zA-Z0-9-_]/g, "_");
      const { default: html2pdf } = await import("html2pdf.js");
      await html2pdf()
        .set({
          margin: 0,
          filename: `Tax_Invoice_${safeNo}.pdf`,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff" },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        })
        .from(pdfRef.current)
        .save();

      toast.success("Tax Invoice PDF downloaded.");
    } catch (error) {
      console.error("Tax invoice PDF generation failed:", error);
      toast.error("Unable to generate PDF. Please try again.");
    } finally {
      invoiceEl.style.transform = "";
      invoiceEl.style.transformOrigin = "";
      setIsDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tax Invoice Generator"
        description="Create GST tax invoices with live A4 preview and PDF download in AL-MAWA International format."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={resetForm}>
              <RotateCcw className="mr-2 h-4 w-4" />
              Reset
            </Button>
            <Button type="button" variant="outline" onClick={handleOpenPreview}>
              <Eye className="mr-2 h-4 w-4" />
              Preview
            </Button>
            <Button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isDownloading}
              className="bg-[#0450b4] text-white hover:bg-[#033e8c]"
            >
              <Download className="mr-2 h-4 w-4" />
              {isDownloading ? "Generating PDF..." : "Generate Tax Invoice PDF"}
            </Button>
          </div>
        }
      />

      {/* Customer & Invoice Details */}
      <Card className="border shadow-sm">
        <CardHeader className="border-b bg-muted/20">
          <CardTitle className="flex items-center gap-2 text-lg">
            <FileText className="h-5 w-5 text-[#0450b4]" />
            Customer &amp; Invoice Details
          </CardTitle>
          <CardDescription>
            Fields marked with <span className="font-semibold text-destructive">*</span> are
            required for generating the Tax Invoice.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="tax-customer-name">
              Customer Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="tax-customer-name"
              placeholder="Enter Customer Name"
              value={form.customerName}
              onChange={(e) => updateField("customerName", e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="tax-company-name">Company Name</Label>
            <Input
              id="tax-company-name"
              placeholder="Enter Company Name"
              value={form.companyName}
              onChange={(e) => updateField("companyName", e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="tax-mobile">
              Mobile Number <span className="text-destructive">*</span>
            </Label>
            <Input
              id="tax-mobile"
              type="tel"
              placeholder="Enter Mobile Number"
              value={form.mobileNumber}
              onChange={(e) => updateField("mobileNumber", e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="tax-address">
              Address <span className="text-destructive">*</span>
            </Label>
            <Input
              id="tax-address"
              placeholder="Enter Address"
              value={form.address}
              onChange={(e) => updateField("address", e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="tax-gstin">GSTIN</Label>
            <Input
              id="tax-gstin"
              placeholder="Enter GSTIN"
              value={form.gstin}
              onChange={(e) => updateField("gstin", e.target.value.toUpperCase())}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="tax-invoice-number">
              Invoice Number <span className="text-destructive">*</span>
            </Label>
            <Input
              id="tax-invoice-number"
              placeholder="Enter Invoice No."
              value={form.invoiceNumber}
              onChange={(e) => updateField("invoiceNumber", e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="tax-invoice-date">
              Invoice Date <span className="text-destructive">*</span>
            </Label>
            <Input
              id="tax-invoice-date"
              type="date"
              value={form.invoiceDate}
              onChange={(e) => updateField("invoiceDate", e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="tax-place-supply">
              Place of Supply <span className="text-destructive">*</span>
            </Label>
            <Input
              id="tax-place-supply"
              placeholder="Pune"
              value={form.placeOfSupply}
              onChange={(e) => updateField("placeOfSupply", e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* Tax Options & Line Items */}
      <Card className="border shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b bg-muted/20 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-lg">Invoice Items &amp; GST</CardTitle>
            <CardDescription>
              Add line items with HSN/SAC, taxable amount, CGST %, SGST %, and optional IGST %.
            </CardDescription>
          </div>
          <Button
            type="button"
            onClick={addItem}
            className="bg-[#0450b4] text-white hover:bg-[#033e8c]"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Add Item
          </Button>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-muted/20 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Checkbox
                id="include-gst"
                checked={form.includeGst}
                onCheckedChange={(checked) => toggleIncludeGst(Boolean(checked))}
              />
              <Label htmlFor="include-gst" className="cursor-pointer font-medium">
                Include GST (CGST + SGST)
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="tax-igst" className="whitespace-nowrap text-sm">
                IGST (%) <span className="text-xs text-muted-foreground">(Optional)</span>
              </Label>
              <Input
                id="tax-igst"
                type="number"
                min="0"
                step="0.01"
                className="w-28"
                placeholder="0"
                value={form.igstPercent}
                onChange={(e) => updateField("igstPercent", e.target.value)}
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#0450b4] hover:bg-[#0450b4]">
                  <TableHead className="w-12 text-center text-white">Sr</TableHead>
                  <TableHead className="min-w-[200px] text-white">Description</TableHead>
                  <TableHead className="min-w-[120px] text-white">HSN/SAC</TableHead>
                  <TableHead className="min-w-[120px] text-white">Amount (₹)</TableHead>
                  <TableHead className="w-24 text-white">CGST %</TableHead>
                  <TableHead className="w-24 text-white">SGST %</TableHead>
                  <TableHead className="w-28 text-right text-white">Total (₹)</TableHead>
                  <TableHead className="w-20 text-center text-white">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {form.items.map((item, idx) => {
                  const rowComputed = computed.items[idx];
                  return (
                    <TableRow key={idx}>
                      <TableCell className="text-center font-medium">{idx + 1}</TableCell>
                      <TableCell>
                        <Input
                          placeholder="Description"
                          value={item.description}
                          onChange={(e) => updateItem(idx, "description", e.target.value)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          placeholder="HSN/SAC"
                          value={item.hsnSac}
                          onChange={(e) => updateItem(idx, "hsnSac", e.target.value)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          value={item.amount}
                          onChange={(e) => updateItem(idx, "amount", e.target.value)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={!form.includeGst}
                          placeholder="0"
                          value={form.includeGst ? item.cgstPercent : "0"}
                          onChange={(e) => updateItem(idx, "cgstPercent", e.target.value)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={!form.includeGst}
                          placeholder="0"
                          value={form.includeGst ? item.sgstPercent : "0"}
                          onChange={(e) => updateItem(idx, "sgstPercent", e.target.value)}
                        />
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        ₹{formatInvoiceNumber(rowComputed?.total ?? 0)}
                      </TableCell>
                      <TableCell className="text-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeItem(idx)}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="mr-1 h-4 w-4" />
                          Remove
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Payment Summary */}
      <Card className="border shadow-sm">
        <CardHeader className="border-b bg-muted/20">
          <CardTitle className="text-lg">Payment Summary</CardTitle>
          <CardDescription>
            Review calculated totals and specify Total Deal Amount &amp; Advance Amount if
            applicable.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 pt-6">
          <div className="grid gap-3 rounded-lg border bg-muted/20 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Sub Total</div>
              <div className="mt-1 text-lg font-bold tabular-nums">
                ₹{formatInvoiceNumber(computed.subTotal)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-muted-foreground">CGST + SGST</div>
              <div className="mt-1 text-lg font-bold tabular-nums">
                ₹{formatInvoiceNumber(computed.totalCgstSgst)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-muted-foreground">
                IGST{" "}
                {computed.igstPercent > 0 ? `(${formatInvoiceNumber(computed.igstPercent)}%)` : ""}
              </div>
              <div className="mt-1 text-lg font-bold tabular-nums">
                ₹{formatInvoiceNumber(computed.totalIgst)}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-[#0450b4]">Invoice Total</div>
              <div className="mt-1 text-lg font-extrabold text-[#0450b4] tabular-nums">
                ₹{formatInvoiceNumber(computed.invoiceTotal)}
              </div>
            </div>
            <div className="border-t pt-2 text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
              <strong className="text-foreground">Total In Words:</strong> {computed.totalInWords}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="tax-total-deal">Total Deal Amount (₹)</Label>
                {!dealSynced && (
                  <button
                    type="button"
                    onClick={() => {
                      setDealSynced(true);
                      updateField("totalDealAmount", "");
                    }}
                    className="text-xs font-medium text-[#0450b4] hover:underline"
                  >
                    Sync with Invoice Total
                  </button>
                )}
              </div>
              <Input
                id="tax-total-deal"
                type="number"
                min="0"
                step="0.01"
                placeholder={formatInvoiceNumber(computed.invoiceTotal)}
                value={
                  dealSynced ? formatInvoiceNumber(computed.invoiceTotal) : form.totalDealAmount
                }
                onChange={(e) => {
                  setDealSynced(false);
                  updateField("totalDealAmount", e.target.value);
                }}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="tax-advance-amount">Advance Amount (₹)</Label>
              <Input
                id="tax-advance-amount"
                type="number"
                min="0"
                step="0.01"
                placeholder="0"
                value={form.advanceAmount}
                onChange={(e) => updateField("advanceAmount", e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="tax-balance-amount">Balance Amount (₹)</Label>
              <Input
                id="tax-balance-amount"
                readOnly
                className="bg-muted/50 font-semibold tabular-nums"
                value={formatInvoiceNumber(computed.balanceAmount)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
            <Button type="button" variant="outline" size="lg" onClick={handleOpenPreview}>
              <Eye className="mr-2 h-4 w-4" />
              Preview Tax Invoice
            </Button>
            <Button
              type="button"
              size="lg"
              onClick={handleDownloadPdf}
              disabled={isDownloading}
              className="bg-[#0450b4] text-white hover:bg-[#033e8c]"
            >
              <Download className="mr-2 h-4 w-4" />
              {isDownloading ? "Generating PDF..." : "Generate Tax Invoice PDF"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Preview Dialog (exact A4 PDF layout) */}
      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-5xl flex-col overflow-hidden p-4">
          <DialogHeader className="flex flex-row items-center justify-between gap-4 pr-6">
            <div>
              <DialogTitle>Tax Invoice Preview</DialogTitle>
              <DialogDescription>
                Verify every detail below before downloading the PDF.
              </DialogDescription>
            </div>
            <Button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isDownloading}
              className="bg-[#0450b4] text-white hover:bg-[#033e8c]"
            >
              <Download className="mr-2 h-4 w-4" />
              {isDownloading ? "Generating PDF..." : "Download PDF"}
            </Button>
          </DialogHeader>

          <div
            ref={previewContainerRef}
            className="flex min-h-0 w-full flex-1 items-start justify-center overflow-auto rounded-lg border bg-slate-100 p-3"
          >
            <div
              style={{
                width: previewLayout.width,
                height: previewLayout.height,
                flex: "0 0 auto",
              }}
              className="shadow-lg"
            >
              <div
                style={{
                  transform: `scale(${previewLayout.scale})`,
                  transformOrigin: "top left",
                }}
              >
                <TaxInvoiceDocument form={form} computed={computed} />
              </div>
            </div>
          </div>

          <DialogFooter className="sm:justify-between">
            <span className="text-xs text-muted-foreground">
              Format: AL-MAWA International A4 Tax Invoice
            </span>
            <Button type="button" variant="outline" onClick={() => setIsPreviewOpen(false)}>
              Close Preview
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hidden full-scale A4 capture target for html2pdf */}
      <div className="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
        <div ref={pdfRef} className="w-[793px] bg-white">
          <TaxInvoiceDocument form={form} computed={computed} />
        </div>
      </div>
    </div>
  );
}
