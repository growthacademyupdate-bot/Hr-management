"use client";

import { forwardRef, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/store";
import { amountInWords } from "@/lib/payroll";
import {
  assertPaymentsWithinDeal,
  calculateInstallments,
  formatReceiptAmount,
  parseRupeesToPaise,
  summarizePayments,
  validateGstRate,
  type PaymentInstallment,
  type PaymentReceiptRecord,
} from "@/lib/payment-receipt";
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
  phone: "+91 95611 79693 | 9561106693",
  email: "hr@al-mawa.international | business@al-mawa.international",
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
  amount: string;
  gstPercent: string;
  paymentNote: string;
};

type ReceiptAmounts = {
  dealAmountPaise: number;
  advanceAmountPaise: number;
  amountReceivedPaise: number;
  gstChargedPaise: number;
  totalReceivedPaise: number;
  balancePaise: number;
  paymentAmountPaise: number;
  paymentGstPaise: number;
  paymentTotalPaise: number;
  installmentNumber: number;
};

const currency = formatReceiptAmount;
const paiseToRupees = (paise: number) => (paise / 100).toFixed(2);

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
  const [isSaving, setIsSaving] = useState(false);
  const [receipts, setReceipts] = useState<PaymentReceiptRecord[]>([]);
  const [selectedDealId, setSelectedDealId] = useState("");
  const [editingPaymentId, setEditingPaymentId] = useState("");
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
    amount: "",
    gstPercent: "18",
    paymentNote: "",
  });

  const selectedDeal = receipts.find((receipt) => receipt.id === selectedDealId) ?? null;
  const editingPayment =
    selectedDeal?.payments.find((payment) => payment.id === editingPaymentId) ?? null;

  const amounts = useMemo<ReceiptAmounts>(() => {
    let dealAmountPaise = 0;
    let gstPercent = 0;
    let payments: PaymentInstallment[] = [];
    try {
      dealAmountPaise = selectedDeal
        ? selectedDeal.dealAmountPaise
        : parseRupeesToPaise(form.dealAmount, "Total deal amount");
      gstPercent = selectedDeal ? selectedDeal.gstPercent : validateGstRate(form.gstPercent);
      payments = selectedDeal ? [...selectedDeal.payments] : [];

      if (form.amount.trim()) {
        const amountPaise = parseRupeesToPaise(form.amount, "Payment amount");
        const candidate: PaymentInstallment = {
          id: editingPayment?.id ?? "draft",
          receiptNumber: form.receiptNumber,
          receiptDate: form.receiptDate,
          paymentMode: form.paymentMode,
          referenceNumber: form.referenceNumber,
          amountPaise,
          gstPaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          totalReceivedPaise: 0,
          paymentNote: form.paymentNote,
        };
        if (editingPayment) {
          payments = payments.map((payment) =>
            payment.id === editingPayment.id ? candidate : payment,
          );
        } else {
          payments = [...payments, candidate];
        }
      }

      payments = calculateInstallments(dealAmountPaise, gstPercent, payments);
      const summary = summarizePayments(dealAmountPaise, payments);
      const currentPayment =
        payments.find((payment) => payment.id === (editingPayment?.id ?? "draft")) ??
        payments[payments.length - 1];
      return {
        ...summary,
        advanceAmountPaise: payments[0]?.amountPaise ?? 0,
        paymentAmountPaise: currentPayment?.amountPaise ?? 0,
        paymentGstPaise: currentPayment?.gstPaise ?? 0,
        paymentTotalPaise: currentPayment?.totalReceivedPaise ?? 0,
        installmentNumber: currentPayment ? payments.indexOf(currentPayment) + 1 : payments.length,
      };
    } catch {
      const summary = summarizePayments(dealAmountPaise, payments);
      return {
        ...summary,
        advanceAmountPaise: payments[0]?.amountPaise ?? 0,
        paymentAmountPaise: 0,
        paymentGstPaise: 0,
        paymentTotalPaise: 0,
        installmentNumber: payments.length + 1,
      };
    }
  }, [editingPayment, form, selectedDeal]);

  const documentPayment = form.amount.trim()
    ? null
    : (editingPayment ??
      (selectedDeal ? selectedDeal.payments[selectedDeal.payments.length - 1] : null));
  const documentForm: ReceiptForm = {
    ...form,
    customerName: selectedDeal?.customerName || form.customerName,
    contactPerson: selectedDeal?.contactPerson || form.contactPerson,
    customerAddress: selectedDeal?.customerAddress || form.customerAddress,
    customerMobile: selectedDeal?.customerMobile || form.customerMobile,
    dealAmount: selectedDeal ? paiseToRupees(selectedDeal.dealAmountPaise) : form.dealAmount,
    gstPercent: selectedDeal ? String(selectedDeal.gstPercent) : form.gstPercent,
    receiptNumber: documentPayment?.receiptNumber || form.receiptNumber,
    receiptDate: documentPayment?.receiptDate || form.receiptDate,
    paymentMode: documentPayment?.paymentMode || form.paymentMode,
    referenceNumber: documentPayment?.referenceNumber || form.referenceNumber,
    paymentNote: documentPayment?.paymentNote || form.paymentNote,
  };

  const authHeaders = useMemo(
    () => ({
      "Content-Type": "application/json",
      "x-user-id": user?.employeeId || user?.id || "",
      "x-user-role": user?.role || "employee",
    }),
    [user],
  );

  useEffect(() => {
    let cancelled = false;
    fetch("/api/payment-receipts", { headers: authHeaders })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success)
          throw new Error(result.error || "Unable to load payment history");
        return result.data.receipts as PaymentReceiptRecord[];
      })
      .then((data) => {
        if (!cancelled) setReceipts(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          console.error("Payment history load failed:", error);
          toast.error(error instanceof Error ? error.message : "Unable to load payment history.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authHeaders]);

  useEffect(() => {
    if (!isPreviewOpen) return;

    let frame = 0;
    const updatePreviewLayout = () => {
      const page = previewContainerRef.current?.querySelector<HTMLElement>(".receipt-document");
      if (!page) return;

      const availableWidth = previewContainerRef.current?.clientWidth ?? window.innerWidth - 64;
      const scale = Math.min(1, (availableWidth - 16) / page.offsetWidth);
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

  const resetDealForm = () => {
    setSelectedDealId("");
    setEditingPaymentId("");
    setForm({
      receiptNumber: "",
      receiptDate: new Date().toISOString().slice(0, 10),
      paymentMode: "Online Transfer",
      referenceNumber: "",
      customerName: "",
      contactPerson: "",
      customerAddress: "",
      customerMobile: "",
      dealAmount: "",
      amount: "",
      gstPercent: "18",
      paymentNote: "",
    });
  };

  const selectDeal = (dealId: string) => {
    const deal = receipts.find((receipt) => receipt.id === dealId);
    setSelectedDealId(dealId);
    setEditingPaymentId("");
    if (!deal) return;
    setForm((current) => ({
      ...current,
      customerName: deal.customerName,
      contactPerson: deal.contactPerson,
      customerAddress: deal.customerAddress,
      customerMobile: deal.customerMobile,
      dealAmount: paiseToRupees(deal.dealAmountPaise),
      amount: "",
      gstPercent: String(deal.gstPercent),
      receiptNumber: "",
      receiptDate: new Date().toISOString().slice(0, 10),
      paymentMode: "Online Transfer",
      referenceNumber: "",
      paymentNote: "",
    }));
  };

  const editPayment = (payment: PaymentInstallment) => {
    setEditingPaymentId(payment.id);
    setForm((current) => ({
      ...current,
      amount: paiseToRupees(payment.amountPaise),
      receiptNumber: payment.receiptNumber,
      receiptDate: payment.receiptDate,
      paymentMode: payment.paymentMode,
      referenceNumber: payment.referenceNumber,
      paymentNote: payment.paymentNote,
    }));
  };

  const savePayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      const amountPaise = parseRupeesToPaise(form.amount, "Payment amount");
      const dealAmountPaise = selectedDeal
        ? selectedDeal.dealAmountPaise
        : parseRupeesToPaise(form.dealAmount, "Total deal amount");
      const gstPercent = selectedDeal ? selectedDeal.gstPercent : validateGstRate(form.gstPercent);
      let candidatePayments = selectedDeal ? [...selectedDeal.payments] : [];
      const candidate: PaymentInstallment = {
        id: editingPaymentId || "draft",
        receiptNumber: form.receiptNumber.trim(),
        receiptDate: form.receiptDate,
        paymentMode: form.paymentMode,
        referenceNumber: form.referenceNumber.trim(),
        amountPaise,
        gstPaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        totalReceivedPaise: 0,
        paymentNote: form.paymentNote.trim(),
      };
      if (editingPaymentId) {
        candidatePayments = candidatePayments.map((payment) =>
          payment.id === editingPaymentId ? candidate : payment,
        );
      } else {
        candidatePayments = [...candidatePayments, candidate];
      }
      const calculatedPayments = calculateInstallments(
        dealAmountPaise,
        gstPercent,
        candidatePayments,
      );
      assertPaymentsWithinDeal(dealAmountPaise, calculatedPayments);

      const requestBody = {
        ...candidate,
        amount: form.amount,
        receiptNumber: form.receiptNumber,
        receiptDate: form.receiptDate,
        paymentMode: form.paymentMode,
        referenceNumber: form.referenceNumber,
        paymentNote: form.paymentNote,
      };
      const url = selectedDeal
        ? editingPaymentId
          ? `/api/payment-receipts/${selectedDeal.id}/payments/${editingPaymentId}`
          : `/api/payment-receipts/${selectedDeal.id}/payments`
        : "/api/payment-receipts";
      const response = await fetch(url, {
        method: selectedDeal ? (editingPaymentId ? "PATCH" : "POST") : "POST",
        headers: authHeaders,
        body: JSON.stringify(
          selectedDeal
            ? requestBody
            : {
                ...requestBody,
                customerName: form.customerName,
                contactPerson: form.contactPerson,
                customerAddress: form.customerAddress,
                customerMobile: form.customerMobile,
                dealAmount: form.dealAmount,
                gstPercent: form.gstPercent,
              },
        ),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to save payment.");
      }

      const saved = result.data as PaymentReceiptRecord;
      setReceipts((current) => [saved, ...current.filter((receipt) => receipt.id !== saved.id)]);
      setSelectedDealId(saved.id);
      setEditingPaymentId("");
      setForm((current) => ({
        ...current,
        customerName: saved.customerName,
        contactPerson: saved.contactPerson,
        customerAddress: saved.customerAddress,
        customerMobile: saved.customerMobile,
        dealAmount: paiseToRupees(saved.dealAmountPaise),
        gstPercent: String(saved.gstPercent),
        amount: "",
        receiptNumber: "",
        receiptDate: new Date().toISOString().slice(0, 10),
        paymentMode: "Online Transfer",
        referenceNumber: "",
        paymentNote: "",
      }));
      toast.success(editingPaymentId ? "Installment updated." : "Payment saved to deal history.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save payment.");
    } finally {
      setIsSaving(false);
    }
  };

  const downloadReceipt = async () => {
    if (!receiptRef.current) {
      toast.error("Receipt preview is not ready. Please try again.");
      return;
    }
    const receiptContent = receiptRef.current.querySelector<HTMLElement>(".receipt-document");
    if (!receiptContent) {
      toast.error("Receipt content is not ready. Please try again.");
      return;
    }
    if (!documentForm.receiptNumber.trim() || amounts.paymentTotalPaise <= 0) {
      toast.error("Enter a receipt number and payment amount before downloading.");
      return;
    }
    if (amounts.balancePaise < 0) {
      toast.error("Total payments cannot exceed the total deal amount.");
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
          filename: `Payment_Receipt_${documentForm.receiptNumber.trim().replace(/[^a-zA-Z0-9-_]/g, "_")}.pdf`,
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
        description="Record customer advances and installments. GST is charged once on the advance only."
      />

      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Deal payment history</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row">
          <Select value={selectedDealId} onValueChange={selectDeal}>
            <SelectTrigger aria-label="Select a deal" className="flex-1">
              <SelectValue placeholder="Select an existing deal to add an installment" />
            </SelectTrigger>
            <SelectContent>
              {receipts.map((receipt) => (
                <SelectItem key={receipt.id} value={receipt.id}>
                  {receipt.customerName} — {currency(receipt.dealAmountPaise)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" onClick={resetDealForm}>
            New deal
          </Button>
        </CardContent>
      </Card>

      <form onSubmit={savePayment} className="max-w-3xl space-y-5">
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
                readOnly={Boolean(selectedDeal)}
                value={form.customerName}
                onChange={(event) => updateForm("customerName", event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-person">Contact person *</Label>
              <Input
                id="contact-person"
                required
                readOnly={Boolean(selectedDeal)}
                value={form.contactPerson}
                onChange={(event) => updateForm("contactPerson", event.target.value)}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="customer-address">Customer address *</Label>
              <Textarea
                id="customer-address"
                required
                readOnly={Boolean(selectedDeal)}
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
                readOnly={Boolean(selectedDeal)}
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
                readOnly={Boolean(selectedDeal)}
                value={form.dealAmount}
                onChange={(event) => updateForm("dealAmount", event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="payment-amount">
                {editingPayment && selectedDeal?.payments[0]?.id === editingPayment.id
                  ? "Advance Amount *"
                  : selectedDeal
                    ? "Installment Amount *"
                    : "Advance Amount *"}
              </Label>
              <Input
                id="payment-amount"
                type="number"
                min="0.01"
                step="0.01"
                required
                value={form.amount}
                onChange={(event) => updateForm("amount", event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {selectedDeal && !editingPayment
                  ? "GST was charged on the first advance; no GST is added to this installment."
                  : amounts.installmentNumber <= 1
                    ? `GST at ${form.gstPercent}% applies to this advance only.`
                    : "GST was charged on the first advance; no GST is added to this installment."}
              </p>
            </div>
            <div className="space-y-2">
              <Label>GST rate *</Label>
              <Select
                disabled={Boolean(selectedDeal)}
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
            <div className="sm:col-span-2 rounded-lg border bg-muted/30 p-4">
              <h3 className="mb-3 font-semibold">Payment summary</h3>
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Total deal amount (including GST)</span>
                  <span className="font-medium">{currency(amounts.dealAmountPaise)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Advance amount</span>
                  <span className="font-medium">{currency(amounts.advanceAmountPaise)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">GST charged (once on advance)</span>
                  <span className="font-medium">{currency(amounts.gstChargedPaise)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Total amount received</span>
                  <span className="font-medium">{currency(amounts.totalReceivedPaise)}</span>
                </div>
                <div className="flex justify-between gap-3 sm:col-span-2">
                  <span className="text-muted-foreground">Remaining balance</span>
                  <span className="font-bold">{currency(amounts.balancePaise)}</span>
                </div>
              </div>
            </div>
            {amounts.balancePaise < 0 && (
              <p className="text-sm font-medium text-destructive sm:col-span-2" role="alert">
                Total received including GST exceeds the total deal amount.
              </p>
            )}
            <div className="sm:col-span-2">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setIsPreviewOpen(true)}>
                  <Eye className="mr-2 h-4 w-4" />
                  Preview receipt
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={downloadReceipt}
                  disabled={isDownloading || amounts.balancePaise < 0}
                >
                  <Download className="mr-2 h-4 w-4" />
                  {isDownloading ? "Preparing receipt..." : "Download receipt PDF"}
                </Button>
                <Button
                  type="submit"
                  className="bg-[#042ca0] text-white hover:bg-[#03217a]"
                  disabled={isSaving || amounts.balancePaise < 0}
                >
                  <Receipt className="mr-2 h-4 w-4" />
                  {isSaving
                    ? "Saving payment..."
                    : editingPaymentId
                      ? "Update installment"
                      : selectedDeal
                        ? "Save installment"
                        : "Save deal and advance"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </form>

      {selectedDeal && (
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle>Installment history — {selectedDeal.customerName}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {selectedDeal.payments.map((payment, index) => (
              <div
                key={payment.id}
                className="flex flex-col justify-between gap-3 rounded-lg border p-3 sm:flex-row sm:items-center"
              >
                <div className="space-y-1 text-sm">
                  <div className="font-medium">
                    {index === 0 ? "Advance payment" : `Installment ${index + 1}`} ·{" "}
                    {payment.receiptNumber}
                  </div>
                  <div className="text-muted-foreground">
                    {formatReceiptDate(payment.receiptDate)} · Principal{" "}
                    {currency(payment.amountPaise)} · GST {currency(payment.gstPaise)} · Received{" "}
                    {currency(payment.totalReceivedPaise)}
                  </div>
                </div>
                <Button type="button" variant="outline" onClick={() => editPayment(payment)}>
                  Edit payment
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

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
            className="flex min-h-0 w-full flex-1 items-start justify-center overflow-auto"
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
                <ReceiptDocument form={documentForm} amounts={amounts} />
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <div className="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
        <div ref={receiptRef} className="h-[1122px] w-[793px] overflow-hidden bg-white">
          <ReceiptDocument form={documentForm} amounts={amounts} />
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
              label={
                amounts.installmentNumber <= 1
                  ? "Advance Amount"
                  : `Installment ${amounts.installmentNumber} Amount`
              }
              value={currency(amounts.paymentAmountPaise)}
            />
            <ReceiptRow
              label={`GST charged on this payment @ ${Number(form.gstPercent)}%`}
              value={currency(amounts.paymentGstPaise)}
            />
            <ReceiptRow
              label="Total GST charged on advance"
              value={currency(amounts.gstChargedPaise)}
            />
            <tr className="bg-[#042ca0] font-bold text-white">
              <td className="px-3 py-3">This Payment Received</td>
              <td className="px-3 py-3 text-right">{currency(amounts.paymentTotalPaise)}</td>
            </tr>
            <ReceiptRow
              label="Total Amount Received (including GST)"
              value={currency(amounts.totalReceivedPaise)}
            />
            <tr className="bg-[#042ca0] font-bold text-white">
              <td className="px-3 py-3">Balance Amount</td>
              <td className="px-3 py-3 text-right">{currency(amounts.balancePaise)}</td>
            </tr>
          </tbody>
        </table>

        <div className="mt-4 rounded-lg border border-[#dedede] bg-[#fafafa] px-3 py-3">
          <b>Amount in Words:</b> {receiptAmountInWords(amounts.paymentTotalPaise)}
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
