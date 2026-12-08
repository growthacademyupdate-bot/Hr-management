"use client";

import { forwardRef } from "react";
import { amountInWords } from "@/lib/payroll";

export const TAX_COMPANY = {
  name: "AL-MAWA INTERNATIONAL",
  website: "www.al-mawa.international",
  phone: "+91 9561179693 / +91 9028322383",
  email: "hr@al-mawa.international | almawainternational@gmail.com",
  cin: "U74103PN2025OPC242652",
  gstin: "27ABDCA0474D1Z1",
  pan: "ABDCA0474D",
  tan: "PNEA54840C",
  bankName: "Punjab National Bank",
  accountName: "AL-MAWA INTERNATIONAL (OPC) PRIVATE LIMITED",
  accountNumber: "6630002100005155",
  ifscCode: "PUNB0663000",
  swiftCode: "0300641",
  branch: "Kharadi, Pune, Maharashtra",
  address:
    "OFFICE NO. 102-103, (NEXUS WORK SPACES), 1ST FLOOR, PRIDE ICON BUILDING, ABOVE ATHITHI RESTAURANT, KHARADI-MUNDHWA ROAD, KHARADI, PUNE, MAHARASHTRA, PIN CODE 411014",
  terms: [
    "1. All payments must be made in favour of AL-MAWA INTERNATIONAL (OPC) PRIVATE LIMITED.",
    "2. Payment is subject to clearance of cheque/online transaction.",
    "3. In case of cheque bounce, client liable to pay ₹1,000/- penalty plus bank charges.",
    "4. Taxes will be charged as applicable under prevailing government laws.",
    "5. Company reserves the right to withhold services in case of non-payment.",
    "6. Once invoice is issued, it cannot be revoked or cancelled.",
    "7. Risk and responsibility transfer to buyer at time of delivery.",
  ],
} as const;

export type TaxAmountMode = "inclusive" | "exclusive";

export interface TaxInvoiceItemInput {
  description: string;
  hsnSac: string;
  amount: string;
  cgstPercent: string;
  sgstPercent: string;
}

export interface ComputedTaxInvoiceItem {
  description: string;
  hsnSac: string;
  enteredAmount: number;
  amount: number;
  withoutGstAmount: number;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstAmount: number;
  gstCutAmount: number;
  withGstAmount: number;
  totalGstPercent: number;
  total: number;
}

export interface GstAmountBreakdown {
  withGst: number;
  withoutGst: number;
  gstCut: number;
}

export interface TaxInvoiceFormState {
  customerName: string;
  companyName: string;
  mobileNumber: string;
  address: string;
  gstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  placeOfSupply: string;
  amountMode: TaxAmountMode;
  includeGst: boolean;
  igstPercent: string;
  items: TaxInvoiceItemInput[];
  totalDealAmount: string;
  advanceAmount: string;
}

export interface ComputedTaxInvoice {
  amountMode: TaxAmountMode;
  items: ComputedTaxInvoiceItem[];
  subTotal: number;
  totalCgst: number;
  totalSgst: number;
  totalCgstSgst: number;
  igstPercent: number;
  totalIgst: number;
  totalGstCut: number;
  invoiceTotal: number;
  totalDealAmount: number;
  advanceAmount: number;
  balanceAmount: number;
  dealBreakdown: GstAmountBreakdown;
  advanceBreakdown: GstAmountBreakdown;
  balanceBreakdown: GstAmountBreakdown;
  effectiveGstPercent: number;
  totalInWords: string;
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function formatInvoiceNumber(value: number): string {
  const rounded = round2(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export function invoiceAmountInWords(value: number): string {
  const rounded = round2(Math.max(0, value));
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);
  if (paise === 0) {
    return `${amountInWords(rupees)}.`;
  }
  const rupeeWords = amountInWords(rupees).replace(/ Rupees Only$/, "");
  const paiseWords = amountInWords(paise).replace(/ Rupees Only$/, "");
  return `${rupeeWords} Rupees and ${paiseWords} Paise Only.`;
}

export function splitAmountByGst(
  amountWithGst: number,
  gstPercent: number,
): GstAmountBreakdown {
  const roundedWithGst = round2(amountWithGst);
  if (roundedWithGst === 0 || gstPercent <= 0) {
    return {
      withGst: roundedWithGst,
      withoutGst: roundedWithGst,
      gstCut: 0,
    };
  }

  const sign = roundedWithGst < 0 ? -1 : 1;
  const absWithGst = Math.abs(roundedWithGst);
  const exactBase = absWithGst / (1 + gstPercent / 100);
  const gstCut = round2((exactBase * gstPercent) / 100);
  const withoutGst = round2(absWithGst - gstCut);

  return {
    withGst: roundedWithGst,
    withoutGst: round2(sign * withoutGst),
    gstCut: round2(sign * gstCut),
  };
}

export function computeTaxInvoice(
  form: TaxInvoiceFormState,
  dealSynced: boolean,
): ComputedTaxInvoice {
  const igstPercent = Math.max(0, Number(form.igstPercent) || 0);
  const amountMode: TaxAmountMode = form.amountMode ?? "inclusive";

  const items: ComputedTaxInvoiceItem[] = form.items.map((item) => {
    const enteredAmount = Math.max(0, Number(item.amount) || 0);
    const cgstPercent = form.includeGst ? Math.max(0, Number(item.cgstPercent) || 0) : 0;
    const sgstPercent = form.includeGst ? Math.max(0, Number(item.sgstPercent) || 0) : 0;
    const totalGstPercent = round2(cgstPercent + sgstPercent + igstPercent);

    let withoutGstAmount: number;
    let cgstAmount: number;
    let sgstAmount: number;
    let igstAmount: number;
    let gstCutAmount: number;
    let withGstAmount: number;

    if (amountMode === "inclusive") {
      withGstAmount = round2(enteredAmount);
      if (totalGstPercent > 0 && enteredAmount > 0) {
        const exactBase = enteredAmount / (1 + totalGstPercent / 100);
        cgstAmount = round2((exactBase * cgstPercent) / 100);
        sgstAmount = round2((exactBase * sgstPercent) / 100);
        igstAmount = round2((exactBase * igstPercent) / 100);
        gstCutAmount = round2(cgstAmount + sgstAmount + igstAmount);
        withoutGstAmount = round2(withGstAmount - gstCutAmount);
      } else {
        cgstAmount = 0;
        sgstAmount = 0;
        igstAmount = 0;
        gstCutAmount = 0;
        withoutGstAmount = withGstAmount;
      }
    } else {
      withoutGstAmount = round2(enteredAmount);
      cgstAmount = round2((withoutGstAmount * cgstPercent) / 100);
      sgstAmount = round2((withoutGstAmount * sgstPercent) / 100);
      igstAmount = round2((withoutGstAmount * igstPercent) / 100);
      gstCutAmount = round2(cgstAmount + sgstAmount + igstAmount);
      withGstAmount = round2(withoutGstAmount + gstCutAmount);
    }

    return {
      description: item.description.trim(),
      hsnSac: item.hsnSac.trim(),
      enteredAmount: round2(enteredAmount),
      amount: withoutGstAmount,
      withoutGstAmount,
      cgstPercent,
      cgstAmount,
      sgstPercent,
      sgstAmount,
      igstAmount,
      gstCutAmount,
      withGstAmount,
      totalGstPercent,
      total: withGstAmount,
    };
  });

  const subTotal = round2(items.reduce((sum, item) => sum + item.withoutGstAmount, 0));
  const totalCgst = round2(items.reduce((sum, item) => sum + item.cgstAmount, 0));
  const totalSgst = round2(items.reduce((sum, item) => sum + item.sgstAmount, 0));
  const totalCgstSgst = round2(totalCgst + totalSgst);
  const totalIgst = round2(items.reduce((sum, item) => sum + item.igstAmount, 0));
  const totalGstCut = round2(totalCgstSgst + totalIgst);
  const invoiceTotal = round2(subTotal + totalGstCut);

  const effectiveGstPercent =
    subTotal > 0 && totalGstCut > 0 ? round2((totalGstCut / subTotal) * 100) : 0;

  const totalDealAmount = dealSynced
    ? invoiceTotal
    : Math.max(0, round2(Number(form.totalDealAmount) || 0));
  const dealBreakdown: GstAmountBreakdown = dealSynced
    ? { withGst: invoiceTotal, withoutGst: subTotal, gstCut: totalGstCut }
    : splitAmountByGst(totalDealAmount, effectiveGstPercent);

  const advanceAmount = Math.max(0, round2(Number(form.advanceAmount) || 0));
  const advanceBreakdown = splitAmountByGst(advanceAmount, effectiveGstPercent);

  const balanceAmount = round2(totalDealAmount - advanceAmount);
  const balanceBreakdown: GstAmountBreakdown = {
    withGst: balanceAmount,
    withoutGst: round2(dealBreakdown.withoutGst - advanceBreakdown.withoutGst),
    gstCut: round2(dealBreakdown.gstCut - advanceBreakdown.gstCut),
  };

  return {
    amountMode,
    items,
    subTotal,
    totalCgst,
    totalSgst,
    totalCgstSgst,
    igstPercent,
    totalIgst,
    totalGstCut,
    invoiceTotal,
    totalDealAmount,
    advanceAmount,
    balanceAmount,
    dealBreakdown,
    advanceBreakdown,
    balanceBreakdown,
    effectiveGstPercent,
    totalInWords: invoiceAmountInWords(invoiceTotal),
  };
}

export const TaxInvoiceDocument = forwardRef<
  HTMLDivElement,
  { form: TaxInvoiceFormState; computed: ComputedTaxInvoice }
>(function TaxInvoiceDocument({ form, computed }, ref) {
  const gstTag =
    computed.effectiveGstPercent > 0
      ? ` (incl. ${formatInvoiceNumber(computed.effectiveGstPercent)}% GST)`
      : "";

  return (
    <div
      ref={ref}
      className="tax-invoice-document"
      style={{
        width: "793px",
        minHeight: "1122px",
        backgroundColor: "#ffffff",
        color: "#1f2937",
        padding: "32px 38px",
        fontFamily: "Arial, Helvetica, sans-serif",
        fontSize: "11px",
        lineHeight: 1.45,
        boxSizing: "border-box",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "18px",
          paddingBottom: "12px",
          borderBottom: "3px solid #0450b4",
        }}
      >
        <img
          src="/al-mawa-international-logo.png"
          alt="AL-MAWA International"
          style={{
            height: "64px",
            width: "150px",
            objectFit: "contain",
            flexShrink: 0,
          }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: "25px",
              fontWeight: 800,
              letterSpacing: "0.02em",
              color: "#0450b4",
              lineHeight: 1.15,
            }}
          >
            {TAX_COMPANY.name}
          </div>
          <div
            style={{
              marginTop: "4px",
              fontSize: "9.5px",
              color: "#334155",
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "8px",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#0450b4"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="2" y1="12" x2="22" y2="12" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
              {TAX_COMPANY.website}
            </span>
            <span style={{ color: "#94a3b8" }}>|</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#0450b4"
                strokeWidth="2"
              >
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
              {TAX_COMPANY.phone}
            </span>
          </div>
          <div
            style={{
              marginTop: "2px",
              fontSize: "9.5px",
              color: "#334155",
              display: "flex",
              alignItems: "center",
              gap: "4px",
            }}
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#0450b4"
              strokeWidth="2"
            >
              <rect x="2" y="4" width="20" height="16" rx="2" />
              <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
            </svg>
            {TAX_COMPANY.email}
          </div>
        </div>
      </div>

      {/* Company Incorporation Details */}
      <div
        style={{
          marginTop: "14px",
          border: "1px solid #d5dce4",
          borderRadius: "6px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            backgroundColor: "#0450b4",
            color: "#ffffff",
            textAlign: "center",
            fontWeight: 700,
            fontSize: "11px",
            padding: "6px 10px",
            letterSpacing: "0.04em",
          }}
        >
          COMPANY INCORPORATION DETAILS
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
            gap: "8px",
            backgroundColor: "#fafafa",
            padding: "10px 12px",
            fontSize: "9px",
            color: "#1e293b",
          }}
        >
          <div>
            <strong>CIN NO:</strong> {TAX_COMPANY.cin}
          </div>
          <div>
            <strong>GSTIN NO:</strong> {TAX_COMPANY.gstin}
          </div>
          <div>
            <strong>PAN NO:</strong> {TAX_COMPANY.pan}
          </div>
          <div>
            <strong>TAN NO:</strong> {TAX_COMPANY.tan}
          </div>
        </div>
      </div>

      {/* Document Heading */}
      <h2
        style={{
          margin: "18px 0 14px",
          textAlign: "center",
          fontSize: "25px",
          fontWeight: 800,
          color: "#000000",
          letterSpacing: "0.03em",
        }}
      >
        TAX INVOICE
      </h2>

      {/* Invoice Meta Row */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "12px",
        }}
      >
        <div
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "6px",
            backgroundColor: "#fafafa",
            padding: "9px 12px",
            fontSize: "10px",
          }}
        >
          <div>
            <strong>Invoice No:</strong> {form.invoiceNumber.trim() || "—"}
          </div>
          <div style={{ marginTop: "2px" }}>
            <strong>Invoice Date:</strong> {form.invoiceDate || "—"}
          </div>
        </div>
        <div
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "6px",
            backgroundColor: "#fafafa",
            padding: "9px 12px",
            fontSize: "10px",
          }}
        >
          <div>
            <strong>Place of Supply:</strong> {form.placeOfSupply.trim() || "Pune"}
          </div>
          <div style={{ marginTop: "2px" }}>
            <strong>GSTIN:</strong> {form.gstin.trim() || "N/A"}
          </div>
        </div>
      </div>

      {/* Customer Details */}
      <div
        style={{
          marginTop: "12px",
          border: "1px solid #d5e2f4",
          borderRadius: "6px",
          backgroundColor: "#f3f7fd",
          padding: "11px 14px",
          minHeight: "96px",
        }}
      >
        <div
          style={{
            textAlign: "center",
            fontSize: "12.5px",
            fontWeight: 700,
            color: "#0450b4",
            marginBottom: "8px",
            letterSpacing: "0.03em",
          }}
        >
          CUSTOMER DETAILS
        </div>
        <div style={{ fontSize: "10.5px", color: "#0f172a", lineHeight: 1.45 }}>
          <div style={{ fontWeight: 700 }}>{form.customerName.trim() || "Customer Name"}</div>
          {form.companyName.trim() ? <div>{form.companyName.trim()}</div> : null}
          <div style={{ whiteSpace: "pre-wrap" }}>{form.address.trim() || "Customer Address"}</div>
          <div>Mobile: {form.mobileNumber.trim() || "—"}</div>
        </div>
      </div>

      {/* Items Table */}
      <div
        style={{
          marginTop: "14px",
          border: "1px solid #cbd5e1",
          borderRadius: "6px",
          overflow: "hidden",
        }}
      >
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            tableLayout: "fixed",
            fontSize: "10px",
          }}
        >
          <colgroup>
            <col style={{ width: "52px" }} />
            <col />
            <col style={{ width: "82px" }} />
            <col style={{ width: "76px" }} />
            <col style={{ width: "44px" }} />
            <col style={{ width: "52px" }} />
            <col style={{ width: "44px" }} />
            <col style={{ width: "52px" }} />
            <col style={{ width: "76px" }} />
          </colgroup>
          <thead>
            <tr style={{ backgroundColor: "#0450b4", color: "#ffffff" }}>
              <th
                style={{
                  padding: "10px 6px",
                  borderRight: "1px solid #2b6ec7",
                  textAlign: "center",
                  verticalAlign: "middle",
                  width: "52px",
                }}
              >
                SR.NO
              </th>
              <th
                style={{
                  padding: "10px 8px",
                  borderRight: "1px solid #2b6ec7",
                  textAlign: "center",
                  verticalAlign: "middle",
                }}
              >
                DESCRIPTION
              </th>
              <th
                style={{
                  padding: "10px 6px",
                  borderRight: "1px solid #2b6ec7",
                  textAlign: "center",
                  verticalAlign: "middle",
                  width: "82px",
                }}
              >
                HSN/SAC
              </th>
              <th
                style={{
                  padding: "10px 8px",
                  borderRight: "1px solid #2b6ec7",
                  textAlign: "center",
                  verticalAlign: "middle",
                  width: "76px",
                }}
              >
                AMOUNT
              </th>
              <th
                colSpan={2}
                style={{
                  padding: 0,
                  borderRight: "1px solid #2b6ec7",
                  verticalAlign: "top",
                  width: "96px",
                }}
              >
                <div
                  style={{
                    padding: "5px 6px",
                    borderBottom: "1px solid #2b6ec7",
                    textAlign: "center",
                  }}
                >
                  CGST
                </div>
                <div
                  style={{
                    display: "flex",
                    width: "100%",
                    fontSize: "9.5px",
                  }}
                >
                  <div
                    style={{
                      width: "44px",
                      padding: "5px 4px",
                      borderRight: "1px solid #2b6ec7",
                      textAlign: "center",
                      boxSizing: "border-box",
                    }}
                  >
                    %
                  </div>
                  <div
                    style={{
                      width: "52px",
                      padding: "5px 4px",
                      textAlign: "center",
                      boxSizing: "border-box",
                    }}
                  >
                    Amt
                  </div>
                </div>
              </th>
              <th
                colSpan={2}
                style={{
                  padding: 0,
                  borderRight: "1px solid #2b6ec7",
                  verticalAlign: "top",
                  width: "96px",
                }}
              >
                <div
                  style={{
                    padding: "5px 6px",
                    borderBottom: "1px solid #2b6ec7",
                    textAlign: "center",
                  }}
                >
                  SGST
                </div>
                <div
                  style={{
                    display: "flex",
                    width: "100%",
                    fontSize: "9.5px",
                  }}
                >
                  <div
                    style={{
                      width: "44px",
                      padding: "5px 4px",
                      borderRight: "1px solid #2b6ec7",
                      textAlign: "center",
                      boxSizing: "border-box",
                    }}
                  >
                    %
                  </div>
                  <div
                    style={{
                      width: "52px",
                      padding: "5px 4px",
                      textAlign: "center",
                      boxSizing: "border-box",
                    }}
                  >
                    Amt
                  </div>
                </div>
              </th>
              <th
                style={{
                  padding: "10px 8px",
                  textAlign: "center",
                  verticalAlign: "middle",
                  width: "76px",
                }}
              >
                TOTAL
              </th>
            </tr>
          </thead>
          <tbody>
            {computed.items.map((item, idx) => (
              <tr
                key={idx}
                style={{
                  backgroundColor: idx % 2 === 0 ? "#ffffff" : "#f8fafc",
                  borderBottom: "1px solid #e2e8f0",
                }}
              >
                <td style={{ padding: "8px 6px", textAlign: "center" }}>{idx + 1}</td>
                <td style={{ padding: "8px 8px", textAlign: "left", wordBreak: "break-word" }}>
                  {item.description || "—"}
                </td>
                <td style={{ padding: "8px 6px", textAlign: "center" }}>{item.hsnSac || "—"}</td>
                <td style={{ padding: "8px 8px", textAlign: "right" }}>
                  {formatInvoiceNumber(item.amount)}
                </td>
                <td style={{ padding: "8px 6px", textAlign: "right" }}>
                  {formatInvoiceNumber(item.cgstPercent)}%
                </td>
                <td style={{ padding: "8px 6px", textAlign: "right" }}>
                  {formatInvoiceNumber(item.cgstAmount)}
                </td>
                <td style={{ padding: "8px 6px", textAlign: "right" }}>
                  {formatInvoiceNumber(item.sgstPercent)}%
                </td>
                <td style={{ padding: "8px 6px", textAlign: "right" }}>
                  {formatInvoiceNumber(item.sgstAmount)}
                </td>
                <td style={{ padding: "8px 8px", textAlign: "right", fontWeight: 600 }}>
                  {formatInvoiceNumber(item.total)}
                </td>
              </tr>
            ))}

            {/* Sub Total Row + Total in Words */}
            <tr style={{ backgroundColor: "#ffffff", borderBottom: "1px solid #e2e8f0" }}>
              <td
                colSpan={3}
                style={{
                  padding: "9px 10px",
                  textAlign: "left",
                  verticalAlign: "top",
                  fontSize: "10px",
                }}
              >
                <strong>Total In Words:</strong> {computed.totalInWords}
              </td>
              <td style={{ padding: "9px 8px", textAlign: "right", fontWeight: 500 }}>Sub Total</td>
              <td colSpan={4} style={{ padding: "9px 8px", textAlign: "right" }}>
                ₹{formatInvoiceNumber(computed.subTotal)}
              </td>
              <td style={{ padding: "9px 8px", textAlign: "right" }}>
                ₹{formatInvoiceNumber(computed.subTotal)}
              </td>
            </tr>

            {/* CGST + SGST Row */}
            <tr style={{ backgroundColor: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
              <td colSpan={3} />
              <td style={{ padding: "8px 8px", textAlign: "right", fontWeight: 500 }}>CGST+SGST</td>
              <td colSpan={4} style={{ padding: "8px 8px", textAlign: "right" }}>
                ₹{formatInvoiceNumber(computed.totalCgstSgst)}
              </td>
              <td style={{ padding: "8px 8px", textAlign: "right" }}>
                ₹{formatInvoiceNumber(computed.totalCgstSgst)}
              </td>
            </tr>

            {/* IGST Row */}
            <tr style={{ backgroundColor: "#ffffff", borderBottom: "1px solid #e2e8f0" }}>
              <td colSpan={3} />
              <td style={{ padding: "8px 8px", textAlign: "right", fontWeight: 500 }}>
                IGST
                {computed.igstPercent > 0 ? ` (${formatInvoiceNumber(computed.igstPercent)}%)` : ""}
              </td>
              <td colSpan={4} style={{ padding: "8px 8px", textAlign: "right" }}>
                ₹{formatInvoiceNumber(computed.totalIgst)}
              </td>
              <td style={{ padding: "8px 8px", textAlign: "right" }}>
                ₹{formatInvoiceNumber(computed.totalIgst)}
              </td>
            </tr>

            {/* Invoice Total Row */}
            <tr style={{ backgroundColor: "#0450b4", color: "#ffffff", fontWeight: 700 }}>
              <td colSpan={3} />
              <td style={{ padding: "9px 8px", textAlign: "right" }}>Invoice Total</td>
              <td colSpan={4} style={{ padding: "9px 8px", textAlign: "right" }}>
                ₹{formatInvoiceNumber(computed.invoiceTotal)}
              </td>
              <td style={{ padding: "9px 8px", textAlign: "right" }}>
                ₹{formatInvoiceNumber(computed.invoiceTotal)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Bank Details & Payment Summary */}
      <div
        style={{
          marginTop: "14px",
          display: "grid",
          gridTemplateColumns: "1.12fr 1fr",
          gap: "12px",
        }}
      >
        <div
          style={{
            border: "1px solid #d5dce4",
            borderRadius: "6px",
            backgroundColor: "#fafafa",
            padding: "11px 13px",
            fontSize: "9.5px",
            lineHeight: 1.5,
          }}
        >
          <div
            style={{
              fontSize: "10.5px",
              fontWeight: 700,
              color: "#0450b4",
              marginBottom: "6px",
              letterSpacing: "0.03em",
            }}
          >
            BANK DETAILS
          </div>
          <div>
            <strong>Bank Name:</strong> {TAX_COMPANY.bankName}
          </div>
          <div>
            <strong>Account Name:</strong> {TAX_COMPANY.accountName}
          </div>
          <div>
            <strong>Account Number:</strong> {TAX_COMPANY.accountNumber}
          </div>
          <div>
            <strong>IFSC Code:</strong> {TAX_COMPANY.ifscCode}
          </div>
          <div>
            <strong>SWIFT Code:</strong> {TAX_COMPANY.swiftCode}
          </div>
          <div>
            <strong>Branch:</strong> {TAX_COMPANY.branch}
          </div>
        </div>

        <div
          style={{
            border: "1px solid #d5dce4",
            borderRadius: "6px",
            backgroundColor: "#fafafa",
            padding: "11px 13px",
            fontSize: "9.5px",
            lineHeight: 1.65,
          }}
        >
          <div
            style={{
              fontSize: "10.5px",
              fontWeight: 700,
              color: "#0450b4",
              marginBottom: "6px",
              letterSpacing: "0.03em",
            }}
          >
            PAYMENT SUMMARY
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
            <strong>Total Deal Amount:</strong>
            <span>
              ₹{formatInvoiceNumber(computed.totalDealAmount)}
              {gstTag}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
            <strong>Advance Amount:</strong>
            <span>
              ₹{formatInvoiceNumber(computed.advanceAmount)}
              {gstTag}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
            <strong>Balance Amount:</strong>
            <span>
              ₹{formatInvoiceNumber(computed.balanceAmount)}
              {gstTag}
            </span>
          </div>
        </div>
      </div>

      {/* Terms and Conditions + Stamp/Signature */}
      <div
        style={{
          marginTop: "14px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: "16px",
        }}
      >
        <div
          style={{
            flex: 1,
            border: "1px solid #d5dce4",
            borderRadius: "6px",
            backgroundColor: "#fafafa",
            padding: "11px 13px",
            fontSize: "9px",
            lineHeight: 1.5,
          }}
        >
          <div
            style={{
              fontSize: "10px",
              fontWeight: 700,
              color: "#0450b4",
              marginBottom: "5px",
              letterSpacing: "0.03em",
            }}
          >
            TERMS AND CONDITIONS
          </div>
          {TAX_COMPANY.terms.map((term) => (
            <div key={term}>{term}</div>
          ))}
        </div>

        <div
          style={{
            width: "190px",
            flexShrink: 0,
            textAlign: "center",
            paddingBottom: "2px",
          }}
        >
          <img
            src="/signature.png"
            alt="Concerned Authority Authorized Signature"
            style={{
              width: "170px",
              height: "auto",
              objectFit: "contain",
              margin: "0 auto",
              display: "block",
            }}
          />
        </div>
      </div>

      {/* Footer Address */}
      <div
        style={{
          marginTop: "14px",
          border: "1px solid #d5dce4",
          borderRadius: "6px",
          padding: "10px 14px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            fontSize: "11.5px",
            fontWeight: 700,
            color: "#0450b4",
            letterSpacing: "0.03em",
          }}
        >
          OUR CORPORATE AND REGISTERED OFFICE ADDRESS
        </div>
        <div style={{ marginTop: "3px", fontSize: "9.5px", color: "#1e293b" }}>
          {TAX_COMPANY.address}
        </div>
      </div>
    </div>
  );
});
