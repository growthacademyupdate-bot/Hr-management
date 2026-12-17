"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addUtcDays,
  buildDailyBreakdown,
  buildMonthlyWeekBreakdown,
  formatCurrencyInr,
  getMonthBounds,
  getTodayIstDate,
  getWeekBounds,
  parseUtcDate,
  roundCurrency,
  summarizeTiffins,
  type TiffinEntry,
  type TiffinMealType,
} from "@/lib/tiffin";
import { useAuth } from "@/lib/store";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Calculator,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Download,
  IndianRupee,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";

type PeriodMode = "day" | "week" | "month";
type DeleteTarget =
  | { kind: "single"; entry: TiffinEntry }
  | { kind: "selected"; ids: string[]; label: string }
  | { kind: "range"; fromDate: string; toDate: string; label: string; count: number };

const MEAL_TYPES: TiffinMealType[] = ["Lunch", "Dinner", "Breakfast", "Snacks"];
const LAST_PRICE_STORAGE_KEY = "tiffin_last_price_inr";

const MEAL_BADGE_STYLES: Record<string, string> = {
  Lunch: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  Dinner: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30",
  Breakfast: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  Snacks: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
};

function formatHumanDate(dateStr: string, includeYear = true): string {
  const d = parseUtcDate(dateStr);
  return d.toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    ...(includeYear ? { year: "numeric" } : {}),
  });
}

function formatHumanDateWithDay(dateStr: string): string {
  const d = parseUtcDate(dateStr);
  return d.toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number);
  const d = new Date(Date.UTC(y || 2026, (m || 1) - 1, 1));
  return d.toLocaleDateString("en-IN", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  });
}

function shiftMonth(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split("-").map(Number);
  const d = new Date(Date.UTC(y || 2026, (m || 1) - 1 + delta, 1));
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export default function TiffinCalculatorPage() {
  const user = useAuth();
  const canManage = user?.role === "hr" || user?.role === "admin";
  const todayIst = useMemo(() => getTodayIstDate(), []);

  const [periodMode, setPeriodMode] = useState<PeriodMode>("week");
  const [selectedDate, setSelectedDate] = useState<string>(todayIst);
  const [selectedMonth, setSelectedMonth] = useState<string>(todayIst.slice(0, 7));

  const [entries, setEntries] = useState<TiffinEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Quick-add form state
  const [formDate, setFormDate] = useState<string>(todayIst);
  const [formMealType, setFormMealType] = useState<TiffinMealType>("Lunch");
  const [formCount, setFormCount] = useState<string>("1");
  const [formPrice, setFormPrice] = useState<string>("100");
  const [formVendor, setFormVendor] = useState<string>("");
  const [formNotes, setFormNotes] = useState<string>("");
  const countInputRef = useRef<HTMLInputElement | null>(null);

  // Edit dialog state
  const [editingEntry, setEditingEntry] = useState<TiffinEntry | null>(null);
  const [editDate, setEditDate] = useState<string>("");
  const [editMealType, setEditMealType] = useState<TiffinMealType>("Lunch");
  const [editCount, setEditCount] = useState<string>("1");
  const [editPrice, setEditPrice] = useState<string>("0");
  const [editVendor, setEditVendor] = useState<string>("");
  const [editNotes, setEditNotes] = useState<string>("");
  const [savingEdit, setSavingEdit] = useState<boolean>(false);

  // Delete confirmation & multi-select state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deletingBusy, setDeletingBusy] = useState<boolean>(false);

  useEffect(() => {
    try {
      const savedPrice = localStorage.getItem(LAST_PRICE_STORAGE_KEY);
      if (savedPrice && Number.isFinite(Number(savedPrice)) && Number(savedPrice) >= 0) {
        setFormPrice(savedPrice);
      }
    } catch {
      // Ignore storage availability errors
    }
  }, []);

  const activeRange = useMemo(() => {
    if (periodMode === "day") {
      return { fromDate: selectedDate, toDate: selectedDate };
    }
    if (periodMode === "week") {
      const bounds = getWeekBounds(selectedDate);
      return { fromDate: bounds.startDate, toDate: bounds.endDate };
    }
    const bounds = getMonthBounds(selectedMonth);
    return { fromDate: bounds.startDate, toDate: bounds.endDate };
  }, [periodMode, selectedDate, selectedMonth]);

  const authHeaders = useCallback((): Record<string, string> => {
    if (!user) return {};
    return {
      "x-user-role": user.role,
      "x-user-id": user.id,
    };
  }, [user]);

  const fetchEntries = useCallback(async () => {
    if (!user || !canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({
        fromDate: activeRange.fromDate,
        toDate: activeRange.toDate,
      });
      const res = await fetch(`/api/tiffins?${params.toString()}`, {
        headers: authHeaders(),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load tiffin records");
      }
      setEntries(Array.isArray(json.data) ? json.data : []);
      setSelectedIds([]);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not load tiffin records");
    } finally {
      setLoading(false);
    }
  }, [user, canManage, activeRange.fromDate, activeRange.toDate, authHeaders]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  const quickAddPreviewTotal = useMemo(() => {
    const count = Math.max(0, Math.floor(Number(formCount) || 0));
    const price = Math.max(0, Number(formPrice) || 0);
    return roundCurrency(count * price);
  }, [formCount, formPrice]);

  const editPreviewTotal = useMemo(() => {
    const count = Math.max(0, Math.floor(Number(editCount) || 0));
    const price = Math.max(0, Number(editPrice) || 0);
    return roundCurrency(count * price);
  }, [editCount, editPrice]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) => {
      const haystack = `${entry.date} ${entry.mealType} ${entry.vendor || ""} ${entry.notes || ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [entries, searchQuery]);

  const periodSummary = useMemo(() => summarizeTiffins(entries), [entries]);

  const weekDailyBuckets = useMemo(() => {
    if (periodMode !== "week") return [];
    return buildDailyBreakdown(entries, activeRange.fromDate, activeRange.toDate);
  }, [periodMode, entries, activeRange.fromDate, activeRange.toDate]);

  const monthWeekBuckets = useMemo(() => {
    if (periodMode !== "month") return [];
    return buildMonthlyWeekBreakdown(entries, selectedMonth);
  }, [periodMode, entries, selectedMonth]);

  const mealBreakdown = useMemo(() => {
    const map = new Map<string, { mealType: string; tiffins: number; amount: number; count: number }>();
    for (const e of entries) {
      const key = e.mealType || "Lunch";
      const prev = map.get(key) || { mealType: key, tiffins: 0, amount: 0, count: 0 };
      prev.tiffins += Number(e.tiffinCount) || 0;
      prev.amount = roundCurrency(prev.amount + (Number(e.totalAmount) || 0));
      prev.count += 1;
      map.set(key, prev);
    }
    return Array.from(map.values());
  }, [entries]);

  const periodTotalDaysCount = useMemo(() => {
    if (periodMode === "day") return 1;
    if (periodMode === "week") return 7;
    const [y, m] = selectedMonth.split("-").map(Number);
    return new Date(Date.UTC(y || 2026, m || 1, 0)).getUTCDate();
  }, [periodMode, selectedMonth]);

  const handleNavigatePeriod = (direction: -1 | 1) => {
    if (periodMode === "day") {
      setSelectedDate((prev) => addUtcDays(prev, direction));
    } else if (periodMode === "week") {
      setSelectedDate((prev) => addUtcDays(prev, direction * 7));
    } else {
      setSelectedMonth((prev) => shiftMonth(prev, direction));
    }
  };

  const handleJumpToday = () => {
    setSelectedDate(todayIst);
    setSelectedMonth(todayIst.slice(0, 7));
  };

  const handlePrefillQuickAddForDate = (dateStr: string) => {
    setFormDate(dateStr);
    countInputRef.current?.focus();
    countInputRef.current?.select();
    toast.info(`Quick-add date set to ${formatHumanDate(dateStr)}`);
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canManage) return;

    const countNum = Number(formCount);
    const priceNum = Number(formPrice);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(formDate)) {
      toast.error("Please select a valid date.");
      return;
    }
    if (!Number.isInteger(countNum) || countNum < 1) {
      toast.error("Tiffin count must be a whole number of at least 1.");
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      toast.error("Price per tiffin must be 0 or higher.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/tiffins", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          date: formDate,
          mealType: formMealType,
          tiffinCount: countNum,
          pricePerTiffin: roundCurrency(priceNum),
          vendor: formVendor.trim(),
          notes: formNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to add tiffin entry");
      }

      try {
        localStorage.setItem(LAST_PRICE_STORAGE_KEY, String(roundCurrency(priceNum)));
      } catch {
        // Ignore storage errors
      }

      toast.success(
        `Added ${countNum} tiffin${countNum > 1 ? "s" : ""} (${formatCurrencyInr(roundCurrency(countNum * priceNum))}) for ${formatHumanDate(formDate)}`,
      );

      setFormVendor("");
      setFormNotes("");

      // Sync viewed period if the newly logged date lies outside the current window
      const inCurrentWindow = formDate >= activeRange.fromDate && formDate <= activeRange.toDate;
      if (!inCurrentWindow) {
        if (periodMode === "month") {
          setSelectedMonth(formDate.slice(0, 7));
        } else {
          setSelectedDate(formDate);
        }
      } else {
        await fetchEntries();
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not save tiffin entry");
    } finally {
      setSubmitting(false);
    }
  };

  const openEditDialog = (entry: TiffinEntry) => {
    setEditingEntry(entry);
    setEditDate(entry.date);
    setEditMealType((MEAL_TYPES.includes(entry.mealType as TiffinMealType) ? entry.mealType : "Lunch") as TiffinMealType);
    setEditCount(String(entry.tiffinCount));
    setEditPrice(String(entry.pricePerTiffin));
    setEditVendor(entry.vendor || "");
    setEditNotes(entry.notes || "");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry || !user || !canManage) return;

    const countNum = Number(editCount);
    const priceNum = Number(editPrice);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editDate)) {
      toast.error("Please select a valid date.");
      return;
    }
    if (!Number.isInteger(countNum) || countNum < 1) {
      toast.error("Tiffin count must be a whole number of at least 1.");
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      toast.error("Price per tiffin must be 0 or higher.");
      return;
    }

    setSavingEdit(true);
    try {
      const res = await fetch(`/api/tiffins/${editingEntry.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          date: editDate,
          mealType: editMealType,
          tiffinCount: countNum,
          pricePerTiffin: roundCurrency(priceNum),
          vendor: editVendor.trim(),
          notes: editNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update tiffin entry");
      }

      toast.success("Tiffin entry updated");
      setEditingEntry(null);
      await fetchEntries();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not update tiffin entry");
    } finally {
      setSavingEdit(false);
    }
  };

  const allFilteredSelected =
    filteredEntries.length > 0 && filteredEntries.every((entry) => selectedIds.includes(entry.id));

  const toggleSelectAllFiltered = (checked: boolean) => {
    if (checked) {
      setSelectedIds(Array.from(new Set([...selectedIds, ...filteredEntries.map((e) => e.id)])));
    } else {
      const visibleSet = new Set(filteredEntries.map((e) => e.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    }
  };

  const toggleRowSelection = (id: string, checked: boolean) => {
    setSelectedIds((prev) => (checked ? Array.from(new Set([...prev, id])) : prev.filter((item) => item !== id)));
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !user || !canManage) return;
    setDeletingBusy(true);
    try {
      if (deleteTarget.kind === "single") {
        const res = await fetch(`/api/tiffins/${deleteTarget.entry.id}`, {
          method: "DELETE",
          headers: authHeaders(),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to delete tiffin entry");
        }
        toast.success("Tiffin entry deleted");
      } else if (deleteTarget.kind === "selected") {
        const res = await fetch("/api/tiffins", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            ...authHeaders(),
          },
          body: JSON.stringify({ ids: deleteTarget.ids }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to delete selected entries");
        }
        toast.success(`Deleted ${json.data?.deletedCount ?? deleteTarget.ids.length} selected entries`);
      } else {
        const res = await fetch("/api/tiffins", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            ...authHeaders(),
          },
          body: JSON.stringify({
            fromDate: deleteTarget.fromDate,
            toDate: deleteTarget.toDate,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to delete tiffin entries");
        }
        toast.success(`Deleted ${json.data?.deletedCount ?? deleteTarget.count} entries`);
      }

      setDeleteTarget(null);
      await fetchEntries();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not delete tiffin entries");
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (entries.length === 0) {
      toast.info("No tiffin entries to export for the selected period.");
      return;
    }

    const csvEscape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const rows: string[] = [
      ["Date", "Meal Type", "Vendor", "Notes", "Tiffin Count", "Price Per Tiffin (INR)", "Total Amount (INR)"].map(csvEscape).join(","),
      ...entries.map((e) =>
        [
          e.date,
          e.mealType,
          e.vendor || "",
          e.notes || "",
          e.tiffinCount,
          e.pricePerTiffin,
          e.totalAmount,
        ]
          .map(csvEscape)
          .join(","),
      ),
      [
        "TOTAL",
        "",
        "",
        `${periodSummary.entryCount} entries across ${periodSummary.activeDays} days`,
        periodSummary.totalTiffins,
        periodSummary.avgPricePerTiffin,
        periodSummary.totalAmount,
      ]
        .map(csvEscape)
        .join(","),
    ];

    const blob = new Blob([rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `tiffin-report-${activeRange.fromDate}-to-${activeRange.toDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("CSV report downloaded");
  };

  const rangeHeadline = useMemo(() => {
    if (periodMode === "day") return formatHumanDateWithDay(selectedDate);
    if (periodMode === "week") {
      return `${formatHumanDate(activeRange.fromDate, false)} – ${formatHumanDate(activeRange.toDate, true)}`;
    }
    return formatMonthLabel(selectedMonth);
  }, [periodMode, selectedDate, selectedMonth, activeRange.fromDate, activeRange.toDate]);

  if (user === undefined) {
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground gap-2">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span>Loading Tiffin Calculator...</span>
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="max-w-xl mx-auto py-12">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" />
              HR &amp; Admin Access Only
            </CardTitle>
            <CardDescription>
              The Tiffin Calculator module is restricted to HR and Admin accounts.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tiffin Calculator & Expense Tracker"
        description="Log day-wise office tiffin orders with unit pricing and analyze Day, Week, and Month spend totals."
        actions={
          <Button variant="outline" onClick={handleExportCsv} className="gap-2">
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />

      {/* Quick-Add Day-Wise Tiffin Entry */}
      <Card className="border-primary/20 shadow-sm">
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <UtensilsCrossed className="h-4 w-4 text-primary" />
                Add Day-Wise Tiffin Entry
              </CardTitle>
              <CardDescription className="mt-1">
                Enter the date, number of tiffins, and per-tiffin price to calculate and save immediately.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2 text-sm">
              <span className="text-muted-foreground">Calculated Total:</span>
              <span className="font-semibold tabular-nums">
                {Math.max(0, Math.floor(Number(formCount) || 0))} × {formatCurrencyInr(Math.max(0, Number(formPrice) || 0))}
              </span>
              <span className="text-muted-foreground">=</span>
              <span className="text-base font-bold text-primary tabular-nums">
                {formatCurrencyInr(quickAddPreviewTotal)}
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAddEntry} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
            <div className="lg:col-span-2 space-y-1.5">
              <Label htmlFor="tiffin-date">Date</Label>
              <Input
                id="tiffin-date"
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                required
              />
            </div>

            <div className="lg:col-span-2 space-y-1.5">
              <Label htmlFor="tiffin-meal">Meal Type</Label>
              <Select value={formMealType} onValueChange={(v) => setFormMealType(v as TiffinMealType)}>
                <SelectTrigger id="tiffin-meal">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MEAL_TYPES.map((meal) => (
                    <SelectItem key={meal} value={meal}>
                      {meal}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="lg:col-span-1 space-y-1.5">
              <Label htmlFor="tiffin-count">Count</Label>
              <Input
                ref={countInputRef}
                id="tiffin-count"
                type="number"
                min={1}
                step={1}
                value={formCount}
                onChange={(e) => setFormCount(e.target.value)}
                placeholder="10"
                required
              />
            </div>

            <div className="lg:col-span-2 space-y-1.5">
              <Label htmlFor="tiffin-price">Price / Tiffin (₹)</Label>
              <Input
                id="tiffin-price"
                type="number"
                min={0}
                step="0.01"
                value={formPrice}
                onChange={(e) => setFormPrice(e.target.value)}
                placeholder="100"
                required
              />
            </div>

            <div className="lg:col-span-2 space-y-1.5">
              <Label htmlFor="tiffin-vendor">Vendor (Optional)</Label>
              <Input
                id="tiffin-vendor"
                value={formVendor}
                onChange={(e) => setFormVendor(e.target.value)}
                placeholder="e.g. Annapurna Kitchen"
                maxLength={120}
              />
            </div>

            <div className="lg:col-span-2 space-y-1.5">
              <Label htmlFor="tiffin-notes">Notes (Optional)</Label>
              <Input
                id="tiffin-notes"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder="Staff + guests"
                maxLength={300}
              />
            </div>

            <div className="lg:col-span-1">
              <Button type="submit" disabled={submitting} className="w-full gap-1.5">
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Add
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Period Filter & Navigation Bar */}
      <Card>
        <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={periodMode} onValueChange={(v) => setPeriodMode(v as PeriodMode)}>
              <TabsList>
                <TabsTrigger value="day">Day</TabsTrigger>
                <TabsTrigger value="week">Week</TabsTrigger>
                <TabsTrigger value="month">Month</TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Previous period"
                onClick={() => handleNavigatePeriod(-1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>

              {periodMode === "month" ? (
                <Input
                  type="month"
                  aria-label="Select month"
                  value={selectedMonth}
                  onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                  className="w-44"
                />
              ) : (
                <Input
                  type="date"
                  aria-label={periodMode === "week" ? "Select any date in week" : "Select date"}
                  value={selectedDate}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="w-44"
                />
              )}

              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Next period"
                onClick={() => handleNavigatePeriod(1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>

              <Button type="button" variant="ghost" size="sm" onClick={handleJumpToday}>
                {periodMode === "day" ? "Today" : periodMode === "week" ? "This Week" : "This Month"}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="outline" className="px-3 py-1.5 text-xs font-medium bg-muted/40 gap-1.5">
              <CalendarRange className="h-3.5 w-3.5 text-primary" />
              {rangeHeadline}
            </Badge>

            <div className="relative w-full sm:w-56">
              <Search className="h-4 w-4 text-muted-foreground absolute left-2.5 top-2.5" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search vendor, meal, notes..."
                className="pl-8 h-9"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5 flex items-start justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total Tiffins
              </p>
              <p className="text-2xl font-bold mt-1.5 tabular-nums">{periodSummary.totalTiffins}</p>
              <p className="text-xs text-muted-foreground mt-1">
                Across {periodSummary.entryCount} entr{periodSummary.entryCount === 1 ? "y" : "ies"}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
              <UtensilsCrossed className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 flex items-start justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total Spend
              </p>
              <p className="text-2xl font-bold mt-1.5 tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatCurrencyInr(periodSummary.totalAmount)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {periodSummary.activeDays > 0
                  ? `${formatCurrencyInr(roundCurrency(periodSummary.totalAmount / periodSummary.activeDays))} / active day`
                  : "No spend logged yet"}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <IndianRupee className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 flex items-start justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Avg Price / Tiffin
              </p>
              <p className="text-2xl font-bold mt-1.5 tabular-nums">
                {formatCurrencyInr(periodSummary.avgPricePerTiffin)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">Weighted across all entries</p>
            </div>
            <div className="p-2.5 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Calculator className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 flex items-start justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Active Tiffin Days
              </p>
              <p className="text-2xl font-bold mt-1.5 tabular-nums">
                {periodSummary.activeDays}
                <span className="text-sm font-normal text-muted-foreground"> / {periodTotalDaysCount}</span>
              </p>
              <p className="text-xs text-muted-foreground mt-1 capitalize">{periodMode} view coverage</p>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <CalendarDays className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Meal Type Breakdown Strip (when entries exist) */}
      {mealBreakdown.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground mr-1">Meal Breakdown:</span>
          {mealBreakdown.map((m) => (
            <Badge
              key={m.mealType}
              variant="outline"
              className={`px-3 py-1 text-xs font-medium gap-1.5 ${MEAL_BADGE_STYLES[m.mealType] || ""}`}
            >
              <span>{m.mealType}:</span>
              <span className="font-semibold tabular-nums">{m.tiffins} tiffins</span>
              <span>•</span>
              <span className="font-semibold tabular-nums">{formatCurrencyInr(m.amount)}</span>
            </Badge>
          ))}
        </div>
      )}

      {/* WEEK VIEW: Day-by-Day Breakdown */}
      {periodMode === "week" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Week-Wise Daily Breakdown ({rangeHeadline})</CardTitle>
            <CardDescription>
              Monday through Sunday totals. Click any day to inspect its entries or quick-add tiffins for that date.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day &amp; Date</TableHead>
                  <TableHead className="text-right">Entries</TableHead>
                  <TableHead className="text-right">Tiffin Count</TableHead>
                  <TableHead className="text-right">Avg Price</TableHead>
                  <TableHead className="text-right">Day Total</TableHead>
                  <TableHead className="text-right">Quick Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {weekDailyBuckets.map((day) => {
                  const isToday = day.date === todayIst;
                  return (
                    <TableRow key={day.date} className={day.totalTiffins === 0 ? "text-muted-foreground/80" : ""}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          <span className="w-9 text-xs uppercase font-semibold text-muted-foreground">
                            {day.dayName}
                          </span>
                          <span>{formatHumanDate(day.date)}</span>
                          {isToday && (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-primary/40 text-primary">
                              Today
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{day.entryCount}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{day.totalTiffins}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {day.totalTiffins > 0 ? formatCurrencyInr(day.avgPricePerTiffin) : "—"}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrencyInr(day.totalAmount)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => handlePrefillQuickAddForDate(day.date)}
                          >
                            + Add
                          </Button>
                          {day.entryCount > 0 && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => {
                                  setSelectedDate(day.date);
                                  setPeriodMode("day");
                                }}
                              >
                                Day View
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-xs text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: "range",
                                    fromDate: day.date,
                                    toDate: day.date,
                                    label: formatHumanDateWithDay(day.date),
                                    count: day.entryCount,
                                  })
                                }
                              >
                                <Trash2 className="h-3 w-3" />
                                Delete
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-semibold">Weekly Total ({periodSummary.activeDays} active days)</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{periodSummary.entryCount}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{periodSummary.totalTiffins}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {formatCurrencyInr(periodSummary.avgPricePerTiffin)}
                  </TableCell>
                  <TableCell className="text-right font-bold text-primary tabular-nums">
                    {formatCurrencyInr(periodSummary.totalAmount)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* MONTH VIEW: Week-by-Week Breakdown */}
      {periodMode === "month" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Month-Wise Weekly Breakdown ({rangeHeadline})</CardTitle>
            <CardDescription>
              Weekly tiffin count and expenditure rollup for {rangeHeadline}. Click Inspect Week to view its daily table.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Week</TableHead>
                  <TableHead>Date Range</TableHead>
                  <TableHead className="text-right">Active Days</TableHead>
                  <TableHead className="text-right">Entries</TableHead>
                  <TableHead className="text-right">Tiffin Count</TableHead>
                  <TableHead className="text-right">Avg Price</TableHead>
                  <TableHead className="text-right">Week Total</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {monthWeekBuckets.map((wk) => (
                  <TableRow key={wk.weekNumber} className={wk.totalTiffins === 0 ? "text-muted-foreground/80" : ""}>
                    <TableCell className="font-semibold">{wk.label}</TableCell>
                    <TableCell className="text-sm">
                      {formatHumanDate(wk.startDate, false)} – {formatHumanDate(wk.endDate, false)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{wk.activeDays}</TableCell>
                    <TableCell className="text-right tabular-nums">{wk.entryCount}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{wk.totalTiffins}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {wk.totalTiffins > 0 ? formatCurrencyInr(wk.avgPricePerTiffin) : "—"}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatCurrencyInr(wk.totalAmount)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => {
                            setSelectedDate(wk.startDate);
                            setPeriodMode("week");
                          }}
                        >
                          Inspect Week
                        </Button>
                        {wk.entryCount > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1"
                            onClick={() =>
                              setDeleteTarget({
                                kind: "range",
                                fromDate: wk.startDate,
                                toDate: wk.endDate,
                                label: `${wk.label} (${formatHumanDate(wk.startDate, false)} – ${formatHumanDate(wk.endDate, false)})`,
                                count: wk.entryCount,
                              })
                            }
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2} className="font-semibold">
                    Monthly Grand Total
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{periodSummary.activeDays}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{periodSummary.entryCount}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{periodSummary.totalTiffins}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {formatCurrencyInr(periodSummary.avgPricePerTiffin)}
                  </TableCell>
                  <TableCell className="text-right font-bold text-primary tabular-nums">
                    {formatCurrencyInr(periodSummary.totalAmount)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Detailed Entries Table (Day, Week, Month) */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                {periodMode === "day"
                  ? `Entries for ${rangeHeadline}`
                  : periodMode === "week"
                    ? `Detailed Week Entries (${rangeHeadline})`
                    : `All Entries in ${rangeHeadline}`}
              </CardTitle>
              <CardDescription>
                Each logged batch showing tiffin count, price per tiffin, and calculated total.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {loading && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground mr-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Refreshing...
                </span>
              )}
              {selectedIds.length > 0 && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="gap-1.5"
                  onClick={() =>
                    setDeleteTarget({
                      kind: "selected",
                      ids: selectedIds,
                      label: `${selectedIds.length} selected entr${selectedIds.length === 1 ? "y" : "ies"}`,
                    })
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected ({selectedIds.length})
                </Button>
              )}
              {entries.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                  onClick={() =>
                    setDeleteTarget({
                      kind: "range",
                      fromDate: activeRange.fromDate,
                      toDate: activeRange.toDate,
                      label: `${rangeHeadline} (${entries.length} entr${entries.length === 1 ? "y" : "ies"})`,
                      count: entries.length,
                    })
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear {periodMode === "day" ? "Day" : periodMode === "week" ? "Week" : "Month"}
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filteredEntries.length === 0 ? (
            <div className="py-12 text-center border border-dashed rounded-xl bg-muted/20">
              <UtensilsCrossed className="h-8 w-8 mx-auto text-muted-foreground/60 mb-2.5" />
              <p className="text-sm font-medium">
                {entries.length === 0
                  ? "No tiffins logged for this period yet"
                  : "No entries match your search filter"}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {entries.length === 0
                  ? "Use the quick-add form above to log day-wise tiffins with unit pricing."
                  : "Clear the search input to view all entries in this period."}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all entries"
                      checked={allFilteredSelected}
                      onCheckedChange={(checked) => toggleSelectAllFiltered(Boolean(checked))}
                    />
                  </TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Meal</TableHead>
                  <TableHead>Vendor &amp; Notes</TableHead>
                  <TableHead className="text-right">Count</TableHead>
                  <TableHead className="text-right">Price / Tiffin</TableHead>
                  <TableHead className="text-right">Total Cost</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredEntries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell>
                      <Checkbox
                        aria-label={`Select entry on ${entry.date}`}
                        checked={selectedIds.includes(entry.id)}
                        onCheckedChange={(checked) => toggleRowSelection(entry.id, Boolean(checked))}
                      />
                    </TableCell>
                    <TableCell className="font-medium whitespace-nowrap">
                      {formatHumanDateWithDay(entry.date)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`font-medium ${MEAL_BADGE_STYLES[entry.mealType] || "bg-muted"}`}
                      >
                        {entry.mealType || "Lunch"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="max-w-xs">
                        <p className="text-sm font-medium truncate">
                          {entry.vendor || <span className="text-muted-foreground font-normal">—</span>}
                        </p>
                        {entry.notes && (
                          <p className="text-xs text-muted-foreground truncate">{entry.notes}</p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{entry.tiffinCount}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCurrencyInr(entry.pricePerTiffin)}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatCurrencyInr(entry.totalAmount)}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs gap-1"
                          aria-label="Edit tiffin entry"
                          onClick={() => openEditDialog(entry)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs gap-1 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                          aria-label="Delete tiffin entry"
                          onClick={() => setDeleteTarget({ kind: "single", entry })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={4} className="font-semibold">
                    {searchQuery.trim()
                      ? `Filtered Total (${filteredEntries.length} of ${entries.length} entries)`
                      : `Grand Total (${entries.length} entr${entries.length === 1 ? "y" : "ies"})`}
                  </TableCell>
                  <TableCell className="text-right font-bold tabular-nums">
                    {summarizeTiffins(filteredEntries).totalTiffins}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {formatCurrencyInr(summarizeTiffins(filteredEntries).avgPricePerTiffin)}
                  </TableCell>
                  <TableCell className="text-right font-bold text-primary tabular-nums">
                    {formatCurrencyInr(summarizeTiffins(filteredEntries).totalAmount)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Edit Tiffin Entry Dialog */}
      <Dialog open={!!editingEntry} onOpenChange={(open) => !open && setEditingEntry(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Tiffin Entry</DialogTitle>
            <DialogDescription>
              Update the date, quantity, unit price, or vendor details. The total cost updates automatically.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="edit-tiffin-date">Date</Label>
                <Input
                  id="edit-tiffin-date"
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-tiffin-meal">Meal Type</Label>
                <Select value={editMealType} onValueChange={(v) => setEditMealType(v as TiffinMealType)}>
                  <SelectTrigger id="edit-tiffin-meal">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MEAL_TYPES.map((meal) => (
                      <SelectItem key={meal} value={meal}>
                        {meal}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-tiffin-count">Tiffin Count</Label>
                <Input
                  id="edit-tiffin-count"
                  type="number"
                  min={1}
                  step={1}
                  value={editCount}
                  onChange={(e) => setEditCount(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-tiffin-price">Price / Tiffin (₹)</Label>
                <Input
                  id="edit-tiffin-price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-tiffin-vendor">Vendor (Optional)</Label>
              <Input
                id="edit-tiffin-vendor"
                value={editVendor}
                onChange={(e) => setEditVendor(e.target.value)}
                maxLength={120}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-tiffin-notes">Notes (Optional)</Label>
              <Input
                id="edit-tiffin-notes"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                maxLength={300}
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border bg-muted/40 px-3.5 py-2.5 text-sm">
              <span className="text-muted-foreground">Recalculated Total:</span>
              <span className="font-bold text-primary tabular-nums">
                {formatCurrencyInr(editPreviewTotal)}
              </span>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingEntry(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit} className="gap-1.5">
                {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {deleteTarget?.kind === "single"
                ? "Delete Tiffin Entry?"
                : deleteTarget?.kind === "selected"
                  ? "Delete Selected Entries?"
                  : "Clear Tiffin Entries?"}
            </DialogTitle>
            <DialogDescription>
              {deleteTarget?.kind === "single"
                ? `This will permanently remove the ${deleteTarget.entry.mealType} entry on ${formatHumanDateWithDay(deleteTarget.entry.date)} (${deleteTarget.entry.tiffinCount} tiffins • ${formatCurrencyInr(deleteTarget.entry.totalAmount)}).`
                : deleteTarget?.kind === "selected"
                  ? `This will permanently remove ${deleteTarget.label}. This action cannot be undone.`
                  : deleteTarget?.kind === "range"
                    ? `This will permanently delete ${deleteTarget.count} entr${deleteTarget.count === 1 ? "y" : "ies"} for ${deleteTarget.label}. This action cannot be undone.`
                    : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletingBusy}
              onClick={handleConfirmDelete}
              className="gap-1.5"
            >
              {deletingBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              {deleteTarget?.kind === "single" ? "Delete Entry" : "Confirm Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
