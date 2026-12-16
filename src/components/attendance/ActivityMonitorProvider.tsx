"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth, api, clearClientSession } from "@/lib/store";
import {
  DEFAULT_HEARTBEAT_INTERVAL_SECONDS,
  DEFAULT_IDLE_THRESHOLD_MINUTES,
  formatShortDuration,
  getAutoLogoutCutoff,
  getIstDateKey,
  type ActivityStatus,
  type IdleReasonCategory,
} from "@/lib/attendance-activity";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { AlertTriangle, Coffee, MonitorCheck, PauseCircle, PhoneCall, Send } from "lucide-react";
import { toast } from "sonner";

interface PendingReasonLog {
  id: string;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  deductedSeconds: number;
}

interface HeartbeatState {
  attendanceId?: string;
  monitoringEnabled: boolean;
  thresholdMinutes: number;
  currentActivityStatus: ActivityStatus;
  idleSecondsCurrent: number;
  grossSeconds: number;
  deductedIdleSeconds: number;
  netWorkingSeconds: number;
  activityModeNote?: string;
  autoLoggedOut?: boolean;
  pendingReasonLog: PendingReasonLog | null;
}

const REASON_CATEGORIES: { value: IdleReasonCategory; label: string }[] = [
  { value: "client_call", label: "Client Call" },
  { value: "meeting", label: "Team / Client Meeting" },
  { value: "break", label: "Tea / Lunch Break" },
  { value: "technical", label: "Power / Internet / System Issue" },
  { value: "personal", label: "Personal Work" },
  { value: "other", label: "Other" },
];

function formatTimeRange(startIso: string, endIso: string | null): string {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  return `${fmt(startIso)} – ${endIso ? fmt(endIso) : "Now"}`;
}

export function ActivityStatusPill() {
  const user = useAuth();
  const router = useRouter();
  const employeeId = user?.employeeId || user?.id;
  const loginAtMs = user?.loginAtMs;
  const isEmployee = user?.role === "employee" && Boolean(employeeId);

  const [state, setState] = useState<HeartbeatState>({
    monitoringEnabled: true,
    thresholdMinutes: DEFAULT_IDLE_THRESHOLD_MINUTES,
    currentActivityStatus: "active",
    idleSecondsCurrent: 0,
    grossSeconds: 0,
    deductedIdleSeconds: 0,
    netWorkingSeconds: 0,
    pendingReasonLog: null,
  });

  const [category, setCategory] = useState<IdleReasonCategory>("other");
  const [reason, setReason] = useState("");
  const [submittingReason, setSubmittingReason] = useState(false);
  const [modeNote, setModeNote] = useState("");
  const [switchingMode, setSwitchingMode] = useState(false);

  const lastActivityAtRef = useRef<number>(Date.now());
  const tabHiddenAtRef = useRef<number | null>(null);
  const countsRef = useRef({ moves: 0, clicks: 0, keys: 0 });
  const hasActivitySincePingRef = useRef(false);
  const lastStatusRef = useRef<ActivityStatus>("active");
  const isMountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const storageKey = employeeId ? `wm_last_activity_${employeeId}_${getIstDateKey()}` : "";
  const hiddenStorageKey = employeeId ? `wm_tab_hidden_${employeeId}_${getIstDateKey()}` : "";

  const sendHeartbeat = useCallback(
    async (forceHasActivity?: boolean) => {
      if (!isEmployee || !employeeId || !isMountedRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (inFlightRef.current) return;

      const tabHidden =
        typeof document !== "undefined" && document.visibilityState === "hidden";
      const hasActivity =
        typeof forceHasActivity === "boolean" ? forceHasActivity : hasActivitySincePingRef.current;
      const counts = { ...countsRef.current };
      countsRef.current = { moves: 0, clicks: 0, keys: 0 };
      hasActivitySincePingRef.current = false;

      inFlightRef.current = true;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const res = await fetch("/api/attendance/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            employeeId,
            hasActivity,
            tabHidden,
            lastActivityAtMs: lastActivityAtRef.current,
            activityCounts: counts,
            source: "web",
          }),
        });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (isMountedRef.current && json?.success && json.data) {
          const data = json.data as HeartbeatState;
          if (data.autoLoggedOut) {
            clearClientSession();
            toast.info("You were automatically logged out at 6:30 PM.");
            router.push("/");
            return;
          }
          setState(data);
          lastStatusRef.current = data.currentActivityStatus;
        }
      } catch (err) {
        // Restore unsent counters on transient network error; avoid noisy Next.js error overlay
        countsRef.current.moves += counts.moves;
        countsRef.current.clicks += counts.clicks;
        countsRef.current.keys += counts.keys;
        if (hasActivity) hasActivitySincePingRef.current = true;
        if (err instanceof Error && err.name !== "AbortError") {
          console.warn("Activity heartbeat skipped (transient network issue):", err.message);
        }
      } finally {
        inFlightRef.current = false;
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [employeeId, isEmployee, router],
  );

  useEffect(() => {
    isMountedRef.current = true;
    if (!isEmployee || !employeeId) return;

    try {
      const now = Date.now();
      const saved = storageKey ? localStorage.getItem(storageKey) : null;
      if (saved) {
        const parsed = Number(saved);
        if (!Number.isNaN(parsed) && parsed > 0 && parsed <= now) {
          lastActivityAtRef.current = parsed;
        }
      } else if (storageKey) {
        localStorage.setItem(storageKey, String(lastActivityAtRef.current));
      }

      // If tab was hidden & discarded/reloaded by browser, exclude that hidden duration
      const savedHidden = hiddenStorageKey ? localStorage.getItem(hiddenStorageKey) : null;
      if (savedHidden) {
        const hiddenAt = Number(savedHidden);
        if (!Number.isNaN(hiddenAt) && hiddenAt > 0 && hiddenAt <= now) {
          const hiddenDurationMs = Math.max(0, now - hiddenAt);
          lastActivityAtRef.current = Math.min(now, lastActivityAtRef.current + hiddenDurationMs);
          if (storageKey) localStorage.setItem(storageKey, String(lastActivityAtRef.current));
        }
        localStorage.removeItem(hiddenStorageKey);
      }
    } catch {
      // Ignore storage errors
    }

    let lastMoveTrackMs = 0;
    const recordActivity = (kind: "move" | "click" | "key") => {
      const now = Date.now();
      if (kind === "move") {
        countsRef.current.moves += 1;
        if (now - lastMoveTrackMs < 2000) return;
        lastMoveTrackMs = now;
      } else if (kind === "click") {
        countsRef.current.clicks += 1;
      } else {
        countsRef.current.keys += 1;
      }

      const wasStopped = lastStatusRef.current === "stopped";
      lastActivityAtRef.current = now;
      hasActivitySincePingRef.current = true;

      try {
        if (storageKey) localStorage.setItem(storageKey, String(now));
      } catch {
        // Ignore storage errors
      }

      // Immediately notify server when mouse moves after >= 120 min stopped so Reason Modal opens
      if (wasStopped) {
        lastStatusRef.current = "active";
        sendHeartbeat(true);
      }
    };

    const onMouseMove = () => recordActivity("move");
    const onMouseDown = () => recordActivity("click");
    const onKeyDown = () => recordActivity("key");
    const onWheel = () => recordActivity("move");

    const flushTabHidden = () => {
      const now = Date.now();
      if (tabHiddenAtRef.current === null) {
        tabHiddenAtRef.current = now;
        try {
          if (hiddenStorageKey) localStorage.setItem(hiddenStorageKey, String(now));
        } catch {
          // Ignore storage errors
        }
      }

      const payload = JSON.stringify({
        employeeId,
        hasActivity: false,
        tabHidden: true,
        lastActivityAtMs: lastActivityAtRef.current,
        activityCounts: { ...countsRef.current },
        source: "web",
      });

      if (typeof navigator !== "undefined" && navigator.sendBeacon) {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon("/api/attendance/heartbeat", blob);
      } else {
        fetch("/api/attendance/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: payload,
        }).catch(() => {});
      }
    };

    const restoreFromTabSwitch = () => {
      const now = Date.now();
      let hiddenAt = tabHiddenAtRef.current;
      if (hiddenAt === null && hiddenStorageKey) {
        try {
          const savedHidden = localStorage.getItem(hiddenStorageKey);
          if (savedHidden) {
            const parsed = Number(savedHidden);
            if (!Number.isNaN(parsed) && parsed > 0 && parsed <= now) hiddenAt = parsed;
          }
        } catch {
          // Ignore storage errors
        }
      }

      if (hiddenAt !== null && lastStatusRef.current !== "stopped") {
        const hiddenDurationMs = Math.max(0, now - hiddenAt);
        lastActivityAtRef.current = Math.min(now, lastActivityAtRef.current + hiddenDurationMs);
        try {
          if (storageKey) localStorage.setItem(storageKey, String(lastActivityAtRef.current));
        } catch {
          // Ignore storage errors
        }
      }

      tabHiddenAtRef.current = null;
      try {
        if (hiddenStorageKey) localStorage.removeItem(hiddenStorageKey);
      } catch {
        // Ignore storage errors
      }
      sendHeartbeat(true);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushTabHidden();
      } else {
        restoreFromTabSwitch();
      }
    };

    const onOnline = () => {
      sendHeartbeat();
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    window.addEventListener("pointermove", onMouseMove, { passive: true });
    window.addEventListener("mousedown", onMouseDown, { passive: true });
    window.addEventListener("touchstart", onMouseDown, { passive: true });
    window.addEventListener("keydown", onKeyDown, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", flushTabHidden);
    document.addEventListener("visibilitychange", onVisibilityChange);

    sendHeartbeat(false);

    const interval = setInterval(() => {
      if (typeof loginAtMs === "number") {
        const loginDateIst = getIstDateKey(new Date(loginAtMs));
        const cutoffMs = getAutoLogoutCutoff(loginDateIst).getTime();
        if (loginAtMs < cutoffMs && Date.now() >= cutoffMs) {
          sendHeartbeat();
          return;
        }
      }
      sendHeartbeat();
    }, DEFAULT_HEARTBEAT_INTERVAL_SECONDS * 1000);

    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      clearInterval(interval);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("pointermove", onMouseMove);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("touchstart", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", flushTabHidden);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [employeeId, hiddenStorageKey, isEmployee, loginAtMs, sendHeartbeat, storageKey]);

  const handleModeSwitch = async (mode: "active" | "meeting" | "break") => {
    if (!employeeId || switchingMode) return;
    setSwitchingMode(true);
    try {
      const res = await fetch("/api/attendance/mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId,
          mode,
          note:
            mode === "meeting"
              ? modeNote.trim() || "Client Call / Meeting"
              : mode === "break"
                ? modeNote.trim() || "Break"
                : "",
        }),
      });
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || "Failed to update status");
      setModeNote("");
      lastActivityAtRef.current = Date.now();
      try {
        if (storageKey) localStorage.setItem(storageKey, String(lastActivityAtRef.current));
      } catch {
        // Ignore storage errors
      }
      await sendHeartbeat(mode !== "break");
      await api.refreshDB(true);
      toast.success(
        mode === "meeting"
          ? "Switched to Meeting / Call mode (idle deduction paused)."
          : mode === "break"
            ? "Switched to Break mode (working timer paused)."
            : "Resumed Active working mode.",
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to switch mode");
    } finally {
      setSwitchingMode(false);
    }
  };

  const submitIdleResponse = async (isSkipped: boolean) => {
    if (!state.pendingReasonLog || !employeeId || submittingReason) return;
    if (!isSkipped && !reason.trim()) {
      toast.error("Enter a reason to add time back, or click Skip.");
      return;
    }

    setSubmittingReason(true);
    try {
      const res = await fetch("/api/attendance/idle-reason", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId,
          attendanceId: state.attendanceId,
          idleLogId: state.pendingReasonLog.id,
          category,
          reason: isSkipped ? "" : reason.trim(),
          skipped: isSkipped,
        }),
      });
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || "Failed to update idle log");

      toast.success(
        isSkipped
          ? "Skipped — idle period remains deducted."
          : "Reason submitted! Time added back to your working hours and sent to Admin & HR.",
      );
      setReason("");
      setCategory("other");
      await sendHeartbeat(true);
      await api.refreshDB(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not submit response");
    } finally {
      setSubmittingReason(false);
    }
  };

  const handleSubmitReason = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitIdleResponse(false);
  };

  const handleSkipReason = async () => {
    await submitIdleResponse(true);
  };

  if (!isEmployee) return null;

  // Never show an "idle" status until >= 120 min threshold is exceeded
  const statusConfig: Record<
    ActivityStatus,
    { label: string; dotClass: string; badgeClass: string }
  > = {
    active: {
      label: "Active",
      dotClass: "bg-emerald-500",
      badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    },
    stopped: {
      label: `Stopped (${formatShortDuration(state.idleSecondsCurrent)})`,
      dotClass: "bg-red-500",
      badgeClass: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
    },
    meeting: {
      label: "In Meeting",
      dotClass: "bg-violet-500",
      badgeClass: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    },
    break: {
      label: "On Break",
      dotClass: "bg-orange-500",
      badgeClass: "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300",
    },
    offline: {
      label: "Logged Out",
      dotClass: "bg-slate-400",
      badgeClass: "border-slate-300 bg-slate-100 text-slate-600",
    },
  };

  const currentCfg = statusConfig[state.currentActivityStatus] || statusConfig.active;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={`hidden sm:inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition hover:opacity-90 cursor-pointer ${currentCfg.badgeClass}`}
            title="Live Attendance Activity Monitor"
          >
            <span className={`h-2 w-2 rounded-full ${currentCfg.dotClass} animate-pulse`} />
            <span>{currentCfg.label}</span>
            <span className="opacity-60">•</span>
            <span className="font-mono font-semibold">
              {formatShortDuration(state.netWorkingSeconds)}
            </span>
            {state.deductedIdleSeconds > 0 && (
              <span className="text-[11px] font-mono text-red-600 dark:text-red-400">
                (-{formatShortDuration(state.deductedIdleSeconds)})
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 p-2">
          <DropdownMenuLabel className="pb-1">
            <div className="flex items-center justify-between">
              <span>Activity Monitor</span>
              <Badge variant="outline" className="text-[10px]">
                Rule: {state.thresholdMinutes}m
              </Badge>
            </div>
          </DropdownMenuLabel>
          <div className="px-2 py-1.5 text-xs text-muted-foreground space-y-1">
            <div className="flex justify-between">
              <span>Net Working Time:</span>
              <span className="font-semibold text-foreground font-mono">
                {formatShortDuration(state.netWorkingSeconds)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Idle Deducted:</span>
              <span className="font-semibold text-red-600 font-mono">
                {formatShortDuration(state.deductedIdleSeconds)}
              </span>
            </div>
          </div>
          <DropdownMenuSeparator />
          <div className="px-2 py-1.5">
            <Input
              placeholder="Optional note (e.g. Client call)"
              value={modeNote}
              onChange={(e) => setModeNote(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <DropdownMenuItem
            disabled={switchingMode}
            onClick={() => handleModeSwitch("active")}
            className="cursor-pointer"
          >
            <MonitorCheck className="mr-2 h-4 w-4 text-emerald-600" />
            Working (Active)
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={switchingMode}
            onClick={() => handleModeSwitch("meeting")}
            className="cursor-pointer"
          >
            <PhoneCall className="mr-2 h-4 w-4 text-violet-600" />
            In Meeting / Client Call
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={switchingMode}
            onClick={() => handleModeSwitch("break")}
            className="cursor-pointer"
          >
            <Coffee className="mr-2 h-4 w-4 text-orange-600" />
            Take Break (Pause Timer)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Optional 120-Min Reason Window when employee returns after >= threshold mouse inactivity */}
      <Dialog
        open={Boolean(state.pendingReasonLog)}
        onOpenChange={(open) => {
          if (!open && state.pendingReasonLog && !submittingReason) {
            handleSkipReason();
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
              Inactivity Detected
            </DialogTitle>
            <DialogDescription>
              No mouse movement was detected for{" "}
              <strong className="text-foreground">
                {formatShortDuration(state.pendingReasonLog?.durationSeconds)}
              </strong>{" "}
              (exceeded {state.thresholdMinutes} min limit). Enter a reason (optional) to add this
              time back into your total working hours, or click <strong>Skip</strong>.
            </DialogDescription>
          </DialogHeader>

          {state.pendingReasonLog && (
            <form onSubmit={handleSubmitReason} className="space-y-4">
              <div className="rounded-lg border bg-amber-50/70 dark:bg-amber-950/20 p-3 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Inactive Window:</span>
                  <span className="font-semibold">
                    {formatTimeRange(
                      state.pendingReasonLog.startedAt,
                      state.pendingReasonLog.endedAt,
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Time Added Back on Submit:</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                    +{formatShortDuration(state.pendingReasonLog.durationSeconds)}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Select Category</div>
                <div className="flex flex-wrap gap-1.5">
                  {REASON_CATEGORIES.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setCategory(item.value)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                        category === item.value
                          ? "border-primary bg-primary text-primary-foreground"
                          : "bg-background hover:bg-muted"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="idle-reason-input" className="text-xs font-medium">
                  Reason for not working <span className="text-muted-foreground">(Optional)</span>
                </label>
                <Textarea
                  id="idle-reason-input"
                  rows={3}
                  placeholder="Optional: explain why you were away or inactive (e.g., Client discussion, power cut, lunch break)..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>

              <DialogFooter className="gap-2 sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submittingReason}
                  onClick={handleSkipReason}
                  className="w-full sm:w-auto"
                >
                  Skip
                </Button>
                <Button type="submit" disabled={submittingReason} className="w-full sm:w-auto">
                  {submittingReason ? (
                    <>
                      <PauseCircle className="mr-2 h-4 w-4 animate-spin" />
                      Sending to Admin &amp; HR...
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 h-4 w-4" />
                      Submit Reason &amp; Add to Working Hours
                    </>
                  )}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
