"use client";

import { forwardRef, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/store";
import { amountInWords } from "@/lib/payroll";
import { calculateReceiptAmounts, type ReceiptAmounts } from "@/lib/payment-receipt";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Download, Eye, Receipt } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const COMPANY = {
  name: "AL-MAWA INTERNATIONAL",
  website: "www.al-mawa.international",
  phone: "+91 95611 79693 / +91 90283 22383",
  email: "hr@al-mawa.international",
  cin: "U74103PN2025OPC242652",
  gstin: "27ABDCA0474D1Z1",
  pan: "ABDCA0474D",
  tan: "PNEA54840C",
  address:
    "Office No. 102-103, (Nexus Work Spaces), 1st Floor, Pride Icon Building, above Athithi Restaurant, Kharadi-Mundhwa Road, Kharadi, Pune, Maharashtra, PIN Code 411014",
};

const PDF_PAGE_HEIGHT_PX = 1122;

type ReceiptForm = {
  receiptNumber: string;
  receiptDate: string;
  paymentMode: string;
  referenceNumber: string;
  customerName: string;
  contactPerson: string;
  customerAddress: string;
  customerMobile: string;
  dealAmount: string;
  amountReceived: string;
  gstPercent: string;
  paymentNote: string;
};

const currency = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);

const formatReceiptDate = (date: string) =>
  date ? new Date(`${date}T00:00:00`).toLocaleDateString("en-IN") : "";

const receiptAmountInWords = (totalPaise: number) => {
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  if (!paise) return amountInWords(rupees);

  const rupeeWords = amountInWords(rupees).replace(/ Rupees Only$/, "");
  const paiseWords = amountInWords(paise).replace(/ Rupees Only$/, "");
  return `${rupeeWords} Rupees and ${paiseWords} Paise Only`;
};

export default function PaymentReceiptsPage() {
  const user = useAuth();
  const receiptRef = useRef<HTMLDivElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewLayout, setPreviewLayout] = useState({ width: 793, height: 1122, scale: 1 });
  const [form, setForm] = useState<ReceiptForm>({
    receiptNumber: "",
    receiptDate: new Date().toISOString().slice(0, 10),
    paymentMode: "Online Transfer",
    referenceNumber: "",
    customerName: "",
    contactPerson: "",
    customerAddress: "",
    customerMobile: "",
    dealAmount: "",
    amountReceived: "",
    gstPercent: "18",
    paymentNote: "",
  });

  const amounts = useMemo(
    () => calculateReceiptAmounts(form.dealAmount, form.amountReceived, form.gstPercent),
    [form.amountReceived, form.dealAmount, form.gstPercent],
  );

  useEffect(() => {
    if (!isPreviewOpen) return;

    let frame = 0;
    const updatePreviewLayout = () => {
      const page = previewContainerRef.current?.querySelector<HTMLElement>(".receipt-document");
      if (!page) return;

      const scale = Math.min(
        1,
        (window.innerWidth - 64) / page.offsetWidth,
        (window.innerHeight - 160) / page.scrollHeight,
      );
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
  }, [amounts, form, isPreviewOpen]);

  if (!user) return null;
  if (user.role !== "admin" && user.role !== "employee") {
    return <div className="p-8 text-center text-muted-foreground">Access Denied</div>;
  }

  const updateForm = <K extends keyof ReceiptForm>(key: K, value: ReceiptForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const downloadReceipt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!receiptRef.current) {
      toast.error("Receipt preview is not ready. Please try again.");
      return;
    }
    const receiptContent = receiptRef.current.querySelector<HTMLElement>(".receipt-document");
    if (!receiptContent) {
      toast.error("Receipt content is not ready. Please try again.");
      return;
    }
    if (amounts.receivedPaise <= 0) {
      toast.error("Enter an amount received greater than zero.");
      return;
    }
    if (amounts.balancePaise < 0) {
      toast.error("The total received including GST cannot exceed the deal amount.");
      return;
    }

    setIsDownloading(true);
    try {
      const scale = Math.min(1, PDF_PAGE_HEIGHT_PX / receiptContent.scrollHeight);
      receiptContent.style.transform = `scale(${scale})`;
      receiptContent.style.transformOrigin = "top center";

      const { default: html2pdf } = await import("html2pdf.js");
      await html2pdf()
        .set({
          margin: 0,
          filename: `Payment_Receipt_${form.receiptNumber.trim().replace(/[^a-zA-Z0-9-_]/g, "_")}.pdf`,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff" },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        })
        .from(receiptRef.current)
        .save();
      toast.success("Payment receipt downloaded.");
    } catch (error) {
      console.error("Payment receipt PDF download failed:", error);
      toast.error("Unable to download the payment receipt. Please try again.");
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payment Receipts"
        description="Enter the payment details, preview the receipt, then download it as a PDF."
      />

      <form onSubmit={downloadReceipt} className="max-w-3xl space-y-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Receipt className="h-5 w-5" />
              Receipt and payment details
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="receipt-number">Receipt number *</Label>
              <Input
                id="receipt-number"
                required
                value={form.receiptNumber}
                onChange={(event) => updateForm("receiptNumber", event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="receipt-date">Receipt date *</Label>
              <Input
                id="receipt-date"
                type="date"
                required
                value={form.receiptDate}
                onChange={(event) => updateForm("receiptDate", event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Payment mode *</Label>
              <Select
                value={form.paymentMode}
                onValueChange={(value) => updateForm("paymentMode", value)}
              >
                <SelectTrigger aria-label="Payment mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["Online Transfer", "Bank Transfer", "UPI", "Cash", "Cheque", "Card"].map(
                    (mode) => (
                      <SelectItem key={mode} value={mode}>
                        {mode}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reference-number">Payment reference number</Label>
              <Input
                id="reference-number"
                value={form.referenceNumber}
                onChange={(event) => updateForm("referenceNumber", event.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Customer details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="customer-name">Business / customer name *</Label>
              <Input
                id="customer-name"
                required
                value={form.customerName}
                onChange={(event) => updateForm("customerName", event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-person">Contact person *</Label>
              <Input
                id="contact-person"
                required
                value={form.contactPerson}
                onChange={(event) => updateForm("contactPerson", event.target.value)}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="customer-address">Customer address *</Label>
              <Textarea
                id="customer-address"
                required
                value={form.customerAddress}
                onChange={(event) => updateForm("customerAddress", event.target.value)}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="customer-mobile">Mobile number *</Label>
              <Input
                id="customer-mobile"
                type="tel"
                required
                value={form.customerMobile}
                onChange={(event) => updateForm("customerMobile", event.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Amount and GST</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="deal-amount">Total deal amount (including GST) *</Label>
              <Input
                id="deal-amount"
                type="number"
                min="0.01"
                step="0.01"
                required
                value={form.dealAmount}
                onChange={(event) => updateForm("dealAmount", event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="amount-received">Amount received (before GST) *</Label>
              <Input
                id="amount-received"
                type="number"
                min="0"
                step="0.01"
                required
                value={form.amountReceived}
                onChange={(event) => updateForm("amountReceived", event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                GST is calculated on this amount; the deal total includes GST.
              </p>
            </div>
            <div className="space-y-2">
              <Label>GST rate *</Label>
              <Select
                value={form.gstPercent}
                onValueChange={(value) => updateForm("gstPercent", value)}
              >
                <SelectTrigger aria-label="GST rate">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["0", "5", "12", "18", "28"].map((rate) => (
                    <SelectItem key={rate} value={rate}>
                      {rate}%
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="payment-note">Payment note</Label>
              <Textarea
                id="payment-note"
                value={form.paymentNote}
                onChange={(event) => updateForm("paymentNote", event.target.value)}
              />
            </div>
            {amounts.balancePaise < 0 && (
              <p className="text-sm font-medium text-destructive sm:col-span-2" role="alert">
                Amount received including GST exceeds the total deal amount.
              </p>
            )}
            <div className="sm:col-span-2">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setIsPreviewOpen(true)}>
                  <Eye className="mr-2 h-4 w-4" />
                  Preview receipt
                </Button>
                <Button
                  type="submit"
                  className="bg-[#042ca0] text-white hover:bg-[#03217a]"
                  disabled={isDownloading || amounts.balancePaise < 0}
                >
                  <Download className="mr-2 h-4 w-4" />
                  {isDownloading ? "Preparing receipt..." : "Download receipt PDF"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </form>

      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-5xl flex-col overflow-hidden p-4">
          <DialogHeader>
            <DialogTitle>Receipt preview</DialogTitle>
            <DialogDescription>
              Review the receipt details before downloading the PDF.
            </DialogDescription>
          </DialogHeader>
          <div
            ref={previewContainerRef}
            className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden"
          >
            <div
              style={{
                width: previewLayout.width,
                height: previewLayout.height,
                flex: "0 0 auto",
              }}
            >
              <div
                style={{
                  transform: `scale(${previewLayout.scale})`,
                  transformOrigin: "top left",
                }}
              >
                <ReceiptDocument form={form} amounts={amounts} />
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <div className="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
        <div ref={receiptRef} className="h-[1122px] w-[793px] overflow-hidden bg-white">
          <ReceiptDocument form={form} amounts={amounts} />
        </div>
      </div>
    </div>
  );
}

function ReceiptRow({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <tr className={emphasis ? "bg-[#eaf0ff] font-bold" : "bg-[#fffdfa]"}>
      <td className="px-3 py-3">{label}</td>
      <td className="px-3 py-3 text-right">{value}</td>
    </tr>
  );
}

const ReceiptDocument = forwardRef<HTMLDivElement, { form: ReceiptForm; amounts: ReceiptAmounts }>(
  function ReceiptDocument({ form, amounts }, ref) {
    return (
      <div
        ref={ref}
        className="receipt-document h-auto min-h-[1122px] w-[793px] bg-white p-[38px] font-sans text-[12px] leading-[1.4] text-[#1f2937]"
      >
        <div className="flex h-[92px] items-center gap-4 border-b-[3px] border-[#042ca0] pb-3">
          <img
            src="/al-mawa-international-logo.png"
            alt="AL-MAWA International"
            className="h-[76px] w-[160px] object-contain"
          />
          <div className="min-w-0 flex-1 text-center">
            <div className="text-[27px] font-bold tracking-tight text-[#042ca0]">
              {COMPANY.name}
            </div>
            <div className="mt-1 text-[10px]">
              {COMPANY.website} | {COMPANY.phone}
            </div>
            <div className="text-[10px]">{COMPANY.email}</div>
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-[#d6d6d6]">
          <div className="bg-[#042ca0] py-2 text-center font-bold text-white">
            COMPANY INCORPORATION DETAILS
          </div>
          <div className="grid grid-cols-4 gap-2 bg-[#fafafa] px-3 py-3 text-[9px]">
            <div>
              <b>CIN NO:</b> {COMPANY.cin}
            </div>
            <div>
              <b>GSTIN NO:</b> {COMPANY.gstin}
            </div>
            <div>
              <b>PAN NO:</b> {COMPANY.pan}
            </div>
            <div>
              <b>TAN NO:</b> {COMPANY.tan}
            </div>
          </div>
        </div>

        <h2 className="mt-7 text-center text-[27px] font-extrabold text-black">
          PAYMENT RECEIPT (INC. {form.gstPercent}% GST)
        </h2>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-[#dedede] bg-[#fafafa] p-3">
            <div>
              <b>Receipt No:</b> {form.receiptNumber || "—"}
            </div>
            <div>
              <b>Receipt Date:</b> {formatReceiptDate(form.receiptDate) || "—"}
            </div>
          </div>
          <div className="rounded-lg border border-[#dedede] bg-[#fafafa] p-3">
            <div>
              <b>Payment Mode:</b> {form.paymentMode}
            </div>
            <div>
              <b>Reference No:</b> {form.referenceNumber || "---"}
            </div>
          </div>
        </div>

        <section className="mt-4 min-h-[130px] rounded-lg border border-[#c7d4f5] bg-[#eef3ff] p-4">
          <h3 className="text-center text-[16px] font-bold text-[#042ca0]">CUSTOMER DETAILS</h3>
          <div className="mt-4 space-y-1">
            <div className="font-bold uppercase">
              {form.customerName || "Business / Customer Name"}
            </div>
            <div>Mr / Ms {form.contactPerson || "Contact Person"}</div>
            <div className="whitespace-pre-wrap">{form.customerAddress || "Customer address"}</div>
            <div>Mobile: {form.customerMobile || "Customer mobile"}</div>
          </div>
        </section>

        <table className="mt-5 w-full border-collapse overflow-hidden rounded-lg">
          <thead>
            <tr className="bg-[#042ca0] text-left text-white">
              <th className="rounded-tl-lg px-3 py-3">Particulars</th>
              <th className="rounded-tr-lg px-3 py-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            <ReceiptRow
              label="Total Deal Amount (including GST)"
              value={currency(amounts.dealAmountPaise)}
              emphasis
            />
            <ReceiptRow
              label="Amount Received (before GST)"
              value={currency(amounts.receivedPaise)}
            />
            <ReceiptRow
              label={`CGST @ ${Number(form.gstPercent) / 2}%`}
              value={currency(amounts.cgstPaise)}
            />
            <ReceiptRow
              label={`SGST @ ${Number(form.gstPercent) / 2}%`}
              value={currency(amounts.sgstPaise)}
            />
            <tr className="bg-[#042ca0] font-bold text-white">
              <td className="px-3 py-3">Total Amount Received (including GST)</td>
              <td className="px-3 py-3 text-right">{currency(amounts.totalReceivedPaise)}</td>
            </tr>
            <ReceiptRow label="Balance Amount" value={currency(amounts.balancePaise)} emphasis />
          </tbody>
        </table>

        <div className="mt-4 rounded-lg border border-[#dedede] bg-[#fafafa] px-3 py-3">
          <b>Amount in Words:</b> {receiptAmountInWords(amounts.totalReceivedPaise)}
        </div>
        <div className="mt-3 min-h-[58px] rounded-lg border border-[#dedede] bg-[#fafafa] px-3 py-3">
          <b>Payment Note:</b>
          <div className="mt-1 whitespace-pre-wrap">{form.paymentNote || "—"}</div>
        </div>

        <div className="mt-9 flex min-h-[135px] items-end justify-between px-3">
          <div className="w-[190px] text-center">
            <div className="border-t border-black pt-2 font-bold">Customer Signature</div>
          </div>
          <div className="flex w-[220px] flex-col items-center text-center">
            <img
              src="/signature3.jpg"
              alt="Authorized signature"
              className="h-[112px] w-[180px] max-w-full object-contain"
            />
            <div className="w-full border-t border-black pt-2 font-bold">Authorized Signatory</div>
          </div>
        </div>

        <div className="mt-6 rounded-lg border border-[#dedede] px-4 py-3 text-center">
          <div className="font-bold uppercase text-[#042ca0]">
            Our Corporate and Registered Office Address
          </div>
          <div className="mt-2 text-[10px] uppercase">{COMPANY.address}</div>
        </div>
      </div>
    );
  },
);
