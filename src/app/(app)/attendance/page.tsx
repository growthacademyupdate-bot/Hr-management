"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { useAuth, useDB, useGlobalSearch, api } from "@/lib/store";
import { PageHeader } from "@/components/PageHeader";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusBadge } from "@/components/dashboard/SharedDashboardComponents";
import { format, parseISO } from "date-fns";
import { useDataTable } from "@/hooks/useDataTable";
import { SortableHeader } from "@/components/SortableHeader";
import { DataTablePagination } from "@/components/DataTablePagination";
import { formatShortDuration } from "@/lib/attendance-activity";

function formatDuration(seconds?: number) {
  if (!seconds) return "0h 0m";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}

function formatClockTime(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function computeRecordDurations(record: any, todayStr: string) {
  const isToday = record.date === todayStr;
  const hasOpenSession = record.sessions?.some((s: any) => !s.logoutAt);
  const isForgotLogout = Boolean(
    record.isForgotLogout || record.logoutTime === "Forgot Logout" || (!isToday && hasOpenSession),
  );
  const isActiveNow = isToday && hasOpenSession && !record.isForgotLogout;

  let grossSecs =
    record.grossWorkingSeconds ||
    record.totalWorkingSeconds ||
    (record.workingHours ? record.workingHours * 3600 : 0);

  if (isActiveNow) {
    grossSecs = (record.sessions || []).reduce((acc: number, s: any) => {
      if (s.logoutAt) return acc + (s.durationSeconds || 0);
      return acc + Math.max(0, Math.floor((Date.now() - new Date(s.loginAt).getTime()) / 1000));
    }, 0);
  } else if (isForgotLogout && (!grossSecs || grossSecs === 0) && record.firstLoginAt) {
    const loginMs = new Date(record.firstLoginAt).getTime();
    const shiftEndMs = new Date(`${record.date}T18:00:00+05:30`).getTime();
    if (shiftEndMs > loginMs) grossSecs = Math.floor((shiftEndMs - loginMs) / 1000);
  }

  let idleSecs = 0;
  if (Array.isArray(record.idleLogs) && record.idleLogs.length > 0) {
    idleSecs = record.idleLogs.reduce((acc: number, log: any) => {
      if (log.reviewStatus === "approved_as_work") return acc;
      if (log.isActiveIdle && !log.endedAt && log.startedAt) {
        return acc + Math.max(0, Math.floor((Date.now() - new Date(log.startedAt).getTime()) / 1000));
      }
      return acc + Math.max(0, Number(log.deductedSeconds ?? log.durationSeconds ?? 0));
    }, 0);
  } else {
    idleSecs = Math.max(0, Number(record.idleSeconds || 0));
  }

  const netSecs = Math.max(0, grossSecs - idleSecs);
  return { isToday, isForgotLogout, isActiveNow, grossSecs, idleSecs, netSecs };
}

function ActivityStatusPillBadge({
  status,
  idleSeconds = 0,
  modeNote = "",
}: {
  status: string;
  idleSeconds?: number;
  modeNote?: string;
}) {
  if (status === "stopped") {
    return (
      <Badge variant="outline" className="border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400">
        Screen Stopped ({formatShortDuration(idleSeconds)})
      </Badge>
    );
  }
  if (status === "meeting") {
    return (
      <Badge variant="outline" className="border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400">
        In Meeting {modeNote ? `(${modeNote})` : ""}
      </Badge>
    );
  }
  if (status === "break") {
    return (
      <Badge variant="outline" className="border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-400">
        On Break
      </Badge>
    );
  }
  if (status === "offline") {
    return <Badge variant="secondary">Logged Out</Badge>;
  }
  return (
    <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
      Active
    </Badge>
  );
}

export default function AttendancePage() {
  const user = useAuth();
  const db = useDB();
  const globalSearch = useGlobalSearch();
  const [filterDate, setFilterDate] = useState("");
  const [selectedRecord, setSelectedRecord] = useState<any>(null);
  const [activeTab, setActiveTab] = useState("records");

  const [monitorData, setMonitorData] = useState<{
    monitoringEnabled: boolean;
    thresholdMinutes: number;
    liveRows: any[];
    idleReviewItems: any[];
  }>({
    monitoringEnabled: true,
    thresholdMinutes: 120,
    liveRows: [],
    idleReviewItems: [],
  });
  const [loadingMonitor, setLoadingMonitor] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const todayStr = useMemo(() => {
    const d = new Date();
    const dateStr = d.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const [day, month, year] = dateStr.split("/");
    return `${year}-${month}-${day}`;
  }, []);

  const isAdminOrHR = user?.role === "admin" || user?.role === "hr";

  useEffect(() => {
    if (!isAdminOrHR) return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (tabParam === "live-monitor" || tabParam === "idle-reviews" || tabParam === "records") {
      setActiveTab(tabParam);
    }
  }, [isAdminOrHR]);

  const fetchLiveMonitor = useCallback(async () => {
    if (!isAdminOrHR) return;
    setLoadingMonitor(true);
    try {
      const res = await fetch("/api/attendance/live-monitor", { cache: "no-store" });
      const json = await res.json();
      if (json?.success && json.data) {
        setMonitorData(json.data);
      }
    } catch (err) {
      console.error("Failed to fetch live monitor:", err);
    } finally {
      setLoadingMonitor(false);
    }
  }, [isAdminOrHR]);

  useEffect(() => {
    if (!isAdminOrHR) return;
    fetchLiveMonitor();
    const timer = setInterval(fetchLiveMonitor, 20000);
    return () => clearInterval(timer);
  }, [fetchLiveMonitor, isAdminOrHR]);

  const handleIdleReview = async (
    attendanceId: string,
    idleLogId: string,
    action: "approve_as_work" | "keep_deducted",
  ) => {
    if (!user) return;
    setReviewingId(idleLogId);
    try {
      const res = await fetch("/api/attendance/idle-review", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attendanceId,
          idleLogId,
          action,
          reviewerId: user.id,
          reviewerRole: user.role,
        }),
      });
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || "Review failed");

      toast.success(
        action === "approve_as_work"
          ? "Approved as work — deducted time restored to working hours."
          : "Deduction confirmed — idle time kept subtracted.",
      );
      setMonitorData((prev) => ({
        ...prev,
        idleReviewItems: prev.idleReviewItems.map((item) =>
          item.id === idleLogId
            ? {
                ...item,
                reviewStatus: action,
                deductedSeconds: action === "approve_as_work" ? 0 : item.durationSeconds,
              }
            : item,
        ),
      }));
      await fetchLiveMonitor();
      await api.refreshDB(true);
    } catch (err: any) {
      toast.error(err.message || "Failed to review idle entry");
    } finally {
      setReviewingId(null);
    }
  };

  const rawRecords = useMemo(() => {
    let list = db.attendance.map((att) => {
      const emp = db.employees.find((e) => e.id === att.employeeId);
      return {
        ...att,
        employee: emp,
        employeeName: emp?.name || "Unknown",
        employeeIdCode: emp?.id || att.employeeId,
      };
    });

    if (user && !isAdminOrHR) {
      list = list.filter((r) => r.employeeId === (user.employeeId || user.id));
    }

    if (filterDate) {
      list = list.filter((r) => r.date === filterDate);
    }

    return list;
  }, [db.attendance, db.employees, user, isAdminOrHR, filterDate]);

  const {
    search,
    setSearch,
    sortField,
    sortOrder,
    toggleSort,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    totalItems,
    startIndex,
    endIndex,
    paginatedData,
  } = useDataTable({
    data: rawRecords,
    searchFields: (r) => {
      let formattedDate1 = "";
      let formattedDate2 = "";
      try {
        if (r.date) {
          const parsed = parseISO(r.date);
          formattedDate1 = format(parsed, "dd MMM, yyyy");
          formattedDate2 = format(parsed, "MMM dd, yyyy");
        }
      } catch {
        // Ignore invalid date formats
      }

      const { isForgotLogout, isActiveNow, netSecs } = computeRecordDurations(r, todayStr);
      const firstLoginStr = r.firstLoginAt
        ? format(new Date(r.firstLoginAt), "hh:mm a")
        : r.loginTime || "";
      const lastLogoutStr = isActiveNow
        ? "Active Now"
        : isForgotLogout
          ? "Forgot Logout"
          : r.lastLogoutAt
            ? format(new Date(r.lastLogoutAt), "hh:mm a")
            : r.logoutTime || "";
      const statusStr = isActiveNow
        ? "Active Now"
        : isForgotLogout
          ? r.status === "Late" || r.status === "Late (Forgot Logout)"
            ? "Late (Forgot Logout)"
            : "Forgot Logout"
          : r.status || "Absent";
      const totalHoursStr = netSecs ? formatDuration(netSecs) : `${r.workingHours || 0}h`;

      return [
        r.employeeName,
        r.employeeIdCode,
        r.date,
        formattedDate1,
        formattedDate2,
        statusStr,
        firstLoginStr,
        lastLogoutStr,
        totalHoursStr,
      ];
    },
    defaultSortField: "date",
    defaultSortOrder: "desc",
  });

  useEffect(() => {
    setSearch(globalSearch);
  }, [globalSearch, setSearch]);

  const pendingReviewCount = monitorData.idleReviewItems.filter(
    (item) => item.reviewStatus === "pending",
  ).length;

  const liveCounts = useMemo(() => {
    let active = 0;
    let stopped = 0;
    let modeOther = 0;
    let offline = 0;
    for (const row of monitorData.liveRows) {
      if (row.currentActivityStatus === "stopped") stopped++;
      else if (row.currentActivityStatus === "meeting" || row.currentActivityStatus === "break")
        modeOther++;
      else if (row.currentActivityStatus === "offline") offline++;
      else active++;
    }
    return { active, stopped, modeOther, offline };
  }, [monitorData.liveRows]);

  if (!user) return null;

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this attendance record?")) return;
    try {
      await api.deleteAttendance(id);
      toast.success("Attendance record deleted successfully");
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to delete record");
    }
  };

  const recordsContent = (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search attendance..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              api.setGlobalSearch(e.target.value);
            }}
            className="pl-9 bg-card"
          />
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
            className="w-48 bg-card"
          />
          {filterDate && (
            <Button variant="ghost" onClick={() => setFilterDate("")}>
              Clear Date
            </Button>
          )}
        </div>
      </div>

      <Card className="border-0 shadow-sm overflow-hidden">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {isAdminOrHR && (
                    <SortableHeader
                      field="employeeName"
                      currentSortField={sortField}
                      currentSortOrder={sortOrder}
                      onSort={toggleSort}
                    >
                      Employee
                    </SortableHeader>
                  )}
                  <SortableHeader
                    field="date"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={toggleSort}
                  >
                    Date
                  </SortableHeader>
                  <SortableHeader
                    field="firstLoginAt"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={toggleSort}
                  >
                    First Login
                  </SortableHeader>
                  <SortableHeader
                    field="lastLogoutAt"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={toggleSort}
                  >
                    Last Logout
                  </SortableHeader>
                  <SortableHeader
                    field="totalWorkingSeconds"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={toggleSort}
                  >
                    Net Working Hours
                  </SortableHeader>
                  <TableHead>Idle Time &amp; Reason</TableHead>
                  <SortableHeader
                    field="status"
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    onSort={toggleSort}
                  >
                    Status
                  </SortableHeader>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedData.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={isAdminOrHR ? 8 : 7}
                      className="text-center h-32 text-muted-foreground"
                    >
                      No attendance records found.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedData.map((record) => {
                    const { isForgotLogout, isActiveNow, grossSecs, idleSecs, netSecs } =
                      computeRecordDurations(record, todayStr);
                    const displayStatus = isActiveNow
                      ? "Active Now"
                      : isForgotLogout
                        ? record.status === "Late" || record.status === "Late (Forgot Logout)"
                          ? "Late (Forgot Logout)"
                          : "Forgot Logout"
                        : record.status || "Absent";

                    return (
                      <TableRow key={record.id}>
                        {isAdminOrHR && (
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <Avatar className="h-8 w-8">
                                <AvatarImage src={record.employee?.avatar} />
                                <AvatarFallback>{record.employee?.name?.[0]}</AvatarFallback>
                              </Avatar>
                              <div>
                                <div className="font-medium">{record.employee?.name}</div>
                                <div className="text-xs text-muted-foreground">
                                  {record.employee?.id}
                                </div>
                              </div>
                            </div>
                          </TableCell>
                        )}
                        <TableCell className="font-medium">
                          {format(parseISO(record.date), "dd MMM, yyyy")}
                        </TableCell>
                        <TableCell>
                          {record.firstLoginAt
                            ? format(new Date(record.firstLoginAt), "hh:mm a")
                            : record.loginTime || "—"}
                        </TableCell>
                        <TableCell>
                          {isActiveNow ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium text-xs">
                              Active Now
                            </span>
                          ) : isForgotLogout ? (
                            <Badge
                              variant="outline"
                              className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 text-xs font-medium"
                            >
                              Forgot Logout
                            </Badge>
                          ) : record.lastLogoutAt ? (
                            format(new Date(record.lastLogoutAt), "hh:mm a")
                          ) : (
                            record.logoutTime || "—"
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <Badge variant="secondary" className="font-mono w-fit">
                              {netSecs > 0 ? formatDuration(netSecs) : `${record.workingHours || 0}h`}
                            </Badge>
                            {idleSecs > 0 && (
                              <span className="text-[10px] text-muted-foreground font-mono">
                                Gross: {formatDuration(grossSecs)}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1 max-w-[240px]">
                            {idleSecs > 0 && (
                              <Badge
                                variant="outline"
                                className="font-mono border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
                              >
                                -{formatShortDuration(idleSecs)}
                              </Badge>
                            )}
                            {Array.isArray(record.idleLogs) &&
                            record.idleLogs.some((l: any) => l.submittedAt || l.durationSeconds > 0) ? (
                              <div className="space-y-1">
                                {record.idleLogs
                                  .filter((l: any) => l.submittedAt || l.durationSeconds > 0)
                                  .map((l: any) => (
                                    <div key={l.id} className="text-[11px] leading-snug">
                                      <span className="font-mono font-semibold text-foreground">
                                        {formatShortDuration(l.durationSeconds)}
                                      </span>
                                      {l.reason ? (
                                        <span className="text-muted-foreground">
                                          {" "}
                                          — &ldquo;{l.reason}&rdquo;
                                        </span>
                                      ) : (
                                        <span className="text-amber-600 italic"> (Reason pending)</span>
                                      )}
                                    </div>
                                  ))}
                              </div>
                            ) : idleSecs === 0 ? (
                              <span className="text-xs text-muted-foreground">0m</span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={displayStatus} />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedRecord(record)}
                            >
                              View Sessions
                            </Button>
                            {isAdminOrHR && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleDelete(record.id)}
                                className="text-destructive hover:text-destructive hover:bg-destructive/10"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          <DataTablePagination
            page={page}
            pageSize={pageSize}
            totalPages={totalPages}
            totalItems={totalItems}
            startIndex={startIndex}
            endIndex={endIndex}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </CardContent>
      </Card>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance & Activity Monitoring"
        description={
          isAdminOrHR
            ? `Track live employee mouse/keyboard activity, ${monitorData.thresholdMinutes}-minute idle deductions, and submitted reasons.`
            : "View your daily attendance, net working hours, and inactivity logs."
        }
        actions={
          isAdminOrHR ? (
            <Button variant="outline" size="sm" onClick={fetchLiveMonitor} disabled={loadingMonitor}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loadingMonitor ? "animate-spin" : ""}`} />
              Refresh Monitor
            </Button>
          ) : undefined
        }
      />

      {isAdminOrHR ? (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList>
            <TabsTrigger value="records">Attendance Records</TabsTrigger>
            <TabsTrigger value="live-monitor" className="gap-2">
              <Activity className="h-4 w-4" />
              Live Activity Monitor
              {liveCounts.stopped > 0 && (
                <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">
                  {liveCounts.stopped}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="idle-reviews" className="gap-2">
              <AlertTriangle className="h-4 w-4" />
              Idle Reasons &amp; Review
              {pendingReviewCount > 0 && (
                <Badge className="h-5 px-1.5 text-[10px]">{pendingReviewCount}</Badge>
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="records">{recordsContent}</TabsContent>

          <TabsContent value="live-monitor" className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="border-0 shadow-sm">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-muted-foreground">Active Now</div>
                    <div className="text-2xl font-bold text-emerald-600">{liveCounts.active}</div>
                  </div>
                  <Activity className="h-8 w-8 text-emerald-500/30" />
                </CardContent>
              </Card>
              <Card className="border-0 shadow-sm">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-muted-foreground">
                      Stopped (&ge; {monitorData.thresholdMinutes}m)
                    </div>
                    <div className="text-2xl font-bold text-red-600">{liveCounts.stopped}</div>
                  </div>
                  <ShieldAlert className="h-8 w-8 text-red-500/30" />
                </CardContent>
              </Card>
              <Card className="border-0 shadow-sm">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-muted-foreground">Meeting / Break</div>
                    <div className="text-2xl font-bold text-violet-600">{liveCounts.modeOther}</div>
                  </div>
                  <Clock className="h-8 w-8 text-violet-500/30" />
                </CardContent>
              </Card>
              <Card className="border-0 shadow-sm">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-muted-foreground">Logged Out</div>
                    <div className="text-2xl font-bold text-slate-600">{liveCounts.offline}</div>
                  </div>
                  <Clock className="h-8 w-8 text-slate-400/30" />
                </CardContent>
              </Card>
            </div>

            <Card className="border-0 shadow-sm overflow-hidden">
              <CardHeader className="border-b bg-muted/20 py-3">
                <CardTitle className="text-base">Today&apos;s Live Team Activity</CardTitle>
                <CardDescription>
                  Rule: Status stays Active while working or switching tabs; only if mouse has not
                  moved for {monitorData.thresholdMinutes} minutes is time deducted and reason
                  required on return.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Employee</TableHead>
                        <TableHead>Live Status</TableHead>
                        <TableHead>Last Mouse/Key Input</TableHead>
                        <TableHead>Activity Signals</TableHead>
                        <TableHead>Gross</TableHead>
                        <TableHead>Idle Time &amp; Reason</TableHead>
                        <TableHead>Net Working</TableHead>
                        <TableHead>Productivity</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {monitorData.liveRows.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={8} className="h-28 text-center text-muted-foreground">
                            No employee attendance activity recorded today yet.
                          </TableCell>
                        </TableRow>
                      ) : (
                        monitorData.liveRows.map((row) => (
                          <TableRow key={row.attendanceId}>
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <Avatar className="h-8 w-8">
                                  <AvatarImage src={row.avatar} />
                                  <AvatarFallback>{row.employeeName?.[0]}</AvatarFallback>
                                </Avatar>
                                <div>
                                  <div className="font-medium">{row.employeeName}</div>
                                  <div className="text-xs text-muted-foreground">
                                    {row.department || row.employeeId}
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-1">
                                <ActivityStatusPillBadge
                                  status={row.currentActivityStatus}
                                  idleSeconds={row.currentIdleSeconds}
                                  modeNote={row.activityModeNote}
                                />
                                {row.hasSuspiciousJiggle && (
                                  <Badge
                                    variant="outline"
                                    className="w-fit text-[10px] border-amber-500/40 text-amber-600"
                                  >
                                    Unusual Mouse-Only Pattern
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              {formatClockTime(row.lastActivityAt)}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground font-mono">
                              M:{row.activityStats?.mouseMoves || 0} • C:
                              {row.activityStats?.clicks || 0} • K:
                              {row.activityStats?.keyEvents || 0}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {formatShortDuration(row.grossSeconds)}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-red-600">
                              {row.deductedIdleSeconds > 0
                                ? `-${formatShortDuration(row.deductedIdleSeconds)}`
                                : "0m"}
                            </TableCell>
                            <TableCell className="font-mono text-xs font-semibold">
                              {formatShortDuration(row.netWorkingSeconds)}
                            </TableCell>
                            <TableCell>
                              <Badge variant="secondary" className="font-mono">
                                {row.productivity ?? 100}%
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="idle-reviews">
            <Card className="border-0 shadow-sm overflow-hidden">
              <CardHeader className="border-b bg-muted/20 py-3">
                <CardTitle className="text-base">Employee Idle Reasons &amp; Working Hours</CardTitle>
                <CardDescription>
                  Once an employee submits their reason, the idle duration is immediately added back
                  into their total working hours (no Admin/HR approval needed). Both their idle time,
                  message, and total working hours are shown below.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Employee</TableHead>
                        <TableHead>Date &amp; Window</TableHead>
                        <TableHead>Idle Duration</TableHead>
                        <TableHead>Total Working</TableHead>
                        <TableHead>Category &amp; Employee Message</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Optional Override</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {monitorData.idleReviewItems.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={7} className="h-28 text-center text-muted-foreground">
                            No idle reason entries to display yet.
                          </TableCell>
                        </TableRow>
                      ) : (
                        monitorData.idleReviewItems.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell>
                              <div className="flex items-center gap-2.5">
                                <Avatar className="h-8 w-8">
                                  <AvatarImage src={item.avatar} />
                                  <AvatarFallback>{item.employeeName?.[0]}</AvatarFallback>
                                </Avatar>
                                <div>
                                  <div className="font-medium text-sm">{item.employeeName}</div>
                                  <div className="text-xs text-muted-foreground">
                                    {item.employeeId}
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="font-medium">
                                {format(parseISO(item.date), "dd MMM, yyyy")}
                              </div>
                              <div className="text-muted-foreground">
                                {formatClockTime(item.startedAt)} –{" "}
                                {item.endedAt ? formatClockTime(item.endedAt) : "Still Stopped"}
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className="font-mono border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                              >
                                {formatShortDuration(item.durationSeconds)}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge variant="secondary" className="font-mono">
                                {formatShortDuration(item.netWorkingSeconds)}
                              </Badge>
                            </TableCell>
                            <TableCell className="max-w-xs">
                              {item.submittedAt ? (
                                <div className="space-y-1">
                                  <Badge variant="secondary" className="text-[10px] capitalize">
                                    {(item.category || "other").replace("_", " ")}
                                  </Badge>
                                  <div className="text-xs text-foreground">{item.reason}</div>
                                </div>
                              ) : (
                                <span className="text-xs italic text-amber-600">
                                  Waiting for employee to submit reason...
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              {item.reviewStatus === "approved_as_work" ? (
                                <Badge className="bg-emerald-600 text-white">
                                  Included in Hours
                                </Badge>
                              ) : item.reviewStatus === "kept_deducted" ? (
                                <Badge variant="destructive">Kept Deducted</Badge>
                              ) : item.submittedAt ? (
                                <Badge variant="outline" className="border-blue-500/40 text-blue-600">
                                  Reason Submitted
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="border-amber-500/40 text-amber-600">
                                  Pending Reason
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              {item.reviewStatus === "approved_as_work" ? (
                                <span className="text-xs font-medium text-emerald-600">
                                  Approved
                                </span>
                              ) : item.reviewStatus === "kept_deducted" ? (
                                <span className="text-xs font-medium text-red-600">
                                  Kept Deducted
                                </span>
                              ) : (
                                <div className="flex items-center justify-end gap-2">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={reviewingId === item.id}
                                    onClick={() =>
                                      handleIdleReview(
                                        item.attendanceId,
                                        item.id,
                                        "approve_as_work",
                                      )
                                    }
                                    className="text-emerald-600 border-emerald-500/40 hover:bg-emerald-50"
                                  >
                                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                                    Approve Work
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={reviewingId === item.id}
                                    onClick={() =>
                                      handleIdleReview(item.attendanceId, item.id, "keep_deducted")
                                    }
                                    className="text-red-600 border-red-500/40 hover:bg-red-50"
                                  >
                                    <XCircle className="mr-1 h-3.5 w-3.5" />
                                    Keep Cut
                                  </Button>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        recordsContent
      )}

      <Dialog open={!!selectedRecord} onOpenChange={(o) => !o && setSelectedRecord(null)}>
        <DialogContent className="sm:max-w-[520px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Session &amp; Activity History</DialogTitle>
          </DialogHeader>
          {selectedRecord && (
            <div className="space-y-4">
              {(() => {
                const { grossSecs, idleSecs, netSecs } = computeRecordDurations(
                  selectedRecord,
                  todayStr,
                );
                return (
                  <div className="grid grid-cols-2 gap-y-1.5 text-sm rounded-lg border p-3 bg-muted/20">
                    <div className="text-muted-foreground">Date:</div>
                    <div className="font-medium text-right">
                      {format(parseISO(selectedRecord.date), "dd MMM, yyyy")}
                    </div>
                    {isAdminOrHR && (
                      <>
                        <div className="text-muted-foreground">Employee:</div>
                        <div className="font-medium text-right">{selectedRecord.employee?.name}</div>
                      </>
                    )}
                    <div className="text-muted-foreground">Gross Session Time:</div>
                    <div className="font-medium text-right font-mono">
                      {formatDuration(grossSecs)}
                    </div>
                    <div className="text-muted-foreground">Idle Time Deducted:</div>
                    <div className="font-medium text-right font-mono text-red-600">
                      -{formatShortDuration(idleSecs)}
                    </div>
                    <div className="text-muted-foreground font-semibold">Net Working Time:</div>
                    <div className="font-bold text-right text-primary font-mono">
                      {formatDuration(netSecs)}
                    </div>
                  </div>
                );
              })()}

              <div className="rounded-md border bg-muted/40">
                <div className="p-3 font-medium border-b text-sm">Login Sessions</div>
                <div className="p-3 space-y-3">
                  {!selectedRecord.sessions || selectedRecord.sessions.length === 0 ? (
                    <div className="text-sm text-muted-foreground text-center py-2">
                      Legacy record. No detailed session data available.
                    </div>
                  ) : (
                    selectedRecord.sessions.map((session: any, i: number) => {
                      const isSessionToday = selectedRecord.date === todayStr;
                      const isSessionOpen = !session.logoutAt;
                      const isSessionForgot = Boolean(
                        session.forgotLogout || (!isSessionToday && isSessionOpen),
                      );
                      const isSessionActive =
                        isSessionToday && isSessionOpen && !session.forgotLogout;

                      let sessionLogoutText = "—";
                      if (session.logoutAt && !session.forgotLogout) {
                        sessionLogoutText = format(new Date(session.logoutAt), "hh:mm a");
                      } else if (isSessionActive) {
                        sessionLogoutText = "Active";
                      } else if (isSessionForgot) {
                        sessionLogoutText = "Forgot Logout";
                      } else if (session.logoutAt) {
                        sessionLogoutText = format(new Date(session.logoutAt), "hh:mm a");
                      }

                      let dur = session.durationSeconds || 0;
                      if (isSessionActive) {
                        dur += Math.max(
                          0,
                          Math.floor((Date.now() - new Date(session.loginAt).getTime()) / 1000),
                        );
                      } else if (isSessionForgot && dur === 0) {
                        const loginMs = new Date(session.loginAt).getTime();
                        const shiftEndMs = new Date(
                          `${selectedRecord.date}T18:00:00+05:30`,
                        ).getTime();
                        if (shiftEndMs > loginMs) dur = Math.floor((shiftEndMs - loginMs) / 1000);
                      }

                      return (
                        <div
                          key={i}
                          className="flex justify-between items-center text-sm p-2 rounded bg-background border"
                        >
                          <div>
                            <div className="font-medium flex items-center gap-2">
                              <span>Session {i + 1}</span>
                              {isSessionForgot && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1.5 py-0 bg-amber-500/10 text-amber-600 border-amber-500/30"
                                >
                                  Forgot Logout
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {format(new Date(session.loginAt), "hh:mm a")} - {sessionLogoutText}
                            </div>
                          </div>
                          <Badge variant="secondary" className="font-mono">
                            {formatDuration(dur)}
                          </Badge>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {Array.isArray(selectedRecord.idleLogs) && selectedRecord.idleLogs.length > 0 && (
                <div className="rounded-md border bg-muted/40">
                  <div className="p-3 font-medium border-b text-sm">
                    Idle &amp; Non-Working Windows
                  </div>
                  <div className="p-3 space-y-2.5">
                    {selectedRecord.idleLogs.map((log: any) => (
                      <div
                        key={log.id}
                        className="p-2.5 rounded bg-background border text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">
                            {formatClockTime(log.startedAt)} –{" "}
                            {log.endedAt ? formatClockTime(log.endedAt) : "Ongoing"}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className="font-mono text-red-600">
                              {formatShortDuration(log.durationSeconds)}
                            </Badge>
                            {log.reviewStatus === "approved_as_work" ? (
                              <Badge className="bg-emerald-600 text-white text-[10px]">
                                Included in Hours
                              </Badge>
                            ) : log.reviewStatus === "kept_deducted" ? (
                              <Badge variant="destructive" className="text-[10px]">
                                Deducted
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px]">
                                Pending
                              </Badge>
                            )}
                          </div>
                        </div>
                        <div className="text-muted-foreground">
                          <strong className="text-foreground">Reason:</strong>{" "}
                          {log.reason || "No reason submitted yet"}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
