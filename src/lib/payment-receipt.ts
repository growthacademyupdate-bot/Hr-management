export type ReceiptAmounts = {
  receivedPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalReceivedPaise: number;
  dealAmountPaise: number;
  balancePaise: number;
};

const GST_RATES = new Set([0, 5, 12, 18, 28]);

const toPaise = (value: string) => {
  const match = value.trim().match(/^(\d+)(?:\.(\d*))?$/);
  if (!match) return 0;

  const wholeRupees = Number(match[1]);
  if (!Number.isSafeInteger(wholeRupees)) return 0;

  const fraction = match[2] ?? "";
  let paise = wholeRupees * 100 + Number((fraction + "00").slice(0, 2));
  if (fraction.length > 2 && fraction[2] >= "5") paise += 1;

  return Number.isSafeInteger(paise) ? paise : 0;
};

export function calculateReceiptAmounts(
  dealAmount: string,
  amountReceived: string,
  gstPercent: string,
): ReceiptAmounts {
  const rate = Number(gstPercent);
  if (!GST_RATES.has(rate)) {
    throw new Error(`Unsupported GST rate: ${gstPercent}`);
  }

  const receivedPaise = toPaise(amountReceived);
  const dealAmountPaise = toPaise(dealAmount);
  const componentTax =
    Math.floor(receivedPaise / 200) * rate + Math.floor(((receivedPaise % 200) * rate + 100) / 200);
  const cgstPaise = componentTax;
  const sgstPaise = componentTax;
  const totalReceivedPaise = receivedPaise + cgstPaise + sgstPaise;

  return {
    receivedPaise,
    cgstPaise,
    sgstPaise,
    totalReceivedPaise,
    dealAmountPaise,
    balancePaise: dealAmountPaise - totalReceivedPaise,
  };
}
