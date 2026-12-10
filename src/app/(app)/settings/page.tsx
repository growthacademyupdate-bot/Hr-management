"use client";

import { useState, useEffect } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/store";
import { toast } from "sonner";
import { 
  Building, 
  Clock, 
  CalendarRange, 
  Settings2, 
  Save, 
  Loader2,
  Mail,
  Phone,
  MapPin,
  Coffee,
  HelpCircle,
  Calculator,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle
} from "lucide-react";

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<"company" | "attendance" | "leaves" | "payroll" | "system">("company");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  
  const [settings, setSettings] = useState<Record<string, string>>({
    company_name: "AlMawa International",
    company_email: "info@almawainternational.com",
    company_phone: "+91 98765 43210",
    company_address: "Mumbai, Maharashtra, India",
    office_checkin_time: "09:00",
    office_checkout_time: "18:00",
    office_grace_period: "15",
    full_day_hours: "8",
    idle_monitoring_enabled: "true",
    idle_threshold_minutes: "120",
    annual_casual_leaves: "12",
    annual_sick_leaves: "12",
    auto_approve_leaves: "false",
    maintenance_mode: "false",
    email_alerts: "true",
    payroll_pf_enabled: "false",
    payroll_pf_employee_percentage: "12",
    payroll_pf_employer_percentage: "12",
    payroll_pf_wage_ceiling: "0",
    payroll_esi_enabled: "false",
    payroll_esi_employee_percentage: "0.75",
    payroll_esi_employer_percentage: "3.25",
    payroll_hra_percentage: "40",
    payroll_professional_tax_enabled: "false",
    payroll_professional_tax: "0",
    payroll_tds_enabled: "false",
    payroll_company_website: "",
    payroll_authorized_person: "HR / Authorized Person",
    payroll_authorized_designation: "Authorized Signatory",
  });

  useEffect(() => {
    async function loadSettings() {
      try {
        const fetched = await api.getSystemSettings();
        if (fetched && fetched.length > 0) {
          const dict: Record<string, string> = {};
          fetched.forEach((s: any) => {
            dict[s.key] = s.value;
          });
          setSettings(prev => ({ ...prev, ...dict }));
        }
      } catch (err) {
        console.error("Failed to load settings:", err);
        toast.error("Failed to load settings");
      } finally {
        setLoading(false);
      }
    }
    loadSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateSystemSettings(settings);
      window.dispatchEvent(
        new CustomEvent("ems_maintenance_change", {
          detail: { enabled: settings.maintenance_mode === "true" }
        })
      );
      toast.success("Settings saved successfully!");
    } catch (err) {
      console.error("Failed to save settings:", err);
      toast.error("Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const [togglingMaintenance, setTogglingMaintenance] = useState(false);
  const handleToggleMaintenance = async (targetState: boolean) => {
    setTogglingMaintenance(true);
    try {
      const res = await fetch("/api/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: targetState }),
      });
      const data = await res.json();
      if (data.success) {
        updateKey("maintenance_mode", targetState ? "true" : "false");
        window.dispatchEvent(
          new CustomEvent("ems_maintenance_change", {
            detail: { enabled: targetState }
          })
        );
        if (targetState) {
          toast.warning("Maintenance Mode activated! System is offline for Employee and HR logins.");
        } else {
          toast.success("Maintenance Mode deactivated! System is online for all users.");
        }
      } else {
        toast.error("Failed to update maintenance mode");
      }
    } catch (err) {
      console.error("Failed to toggle maintenance mode:", err);
      toast.error("Failed to toggle maintenance mode");
    } finally {
      setTogglingMaintenance(false);
    }
  };

  const updateKey = (key: string, val: string) => {
    setSettings(prev => ({ ...prev, [key]: val }));
  };

  if (loading) {
    return (
      <div className="flex h-100 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const tabItems = [
    { id: "company", name: "Company Profile", icon: Building },
    { id: "attendance", name: "Attendance Rules", icon: Clock },
    { id: "leaves", name: "Leave Policies", icon: CalendarRange },
    { id: "payroll", name: "Payroll", icon: Calculator },
    { id: "system", name: "System Settings", icon: Settings2 },
  ] as const;

  return (
    <div className="space-y-6">
      <PageHeader 
        title="Settings" 
        description="Configure system parameters, attendance tracking criteria, leaves, and organization profile." 
      />

      <div className="flex flex-col md:flex-row gap-6">
        {/* Left Side: Navigation Tabs */}
        <div className="w-full md:w-64 shrink-0 flex flex-row md:flex-col gap-1 overflow-x-auto md:overflow-x-visible pb-2 md:pb-0">
          {tabItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-lg whitespace-nowrap transition-colors duration-150 ${
                  isActive 
                    ? "bg-primary text-primary-foreground shadow-sm" 
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.name}
              </button>
            );
          })}
        </div>

        {/* Right Side: Tab Panel Form */}
        <div className="flex-1">
          <form onSubmit={handleSave} className="space-y-6">
            
            {activeTab === "company" && (
              <Card className="border-0 shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Building className="h-5 w-5 text-primary" />
                    Company Profile
                  </CardTitle>
                  <CardDescription>
                    Update details about your company displayed on reports and invoices.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="company_name">Company Name</Label>
                      <Input 
                        id="company_name" 
                        value={settings.company_name} 
                        onChange={(e) => updateKey("company_name", e.target.value)} 
                        placeholder="e.g. AlMawa International"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="company_email">Official Email</Label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input 
                          id="company_email" 
                          type="email"
                          className="pl-9"
                          value={settings.company_email} 
                          onChange={(e) => updateKey("company_email", e.target.value)} 
                          placeholder="info@almawainternational.com"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="company_phone">Contact Phone</Label>
                      <div className="relative">
                        <Phone className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input 
                          id="company_phone" 
                          className="pl-9"
                          value={settings.company_phone} 
                          onChange={(e) => updateKey("company_phone", e.target.value)} 
                          placeholder="+91 98765 43210"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="company_address">Address</Label>
                      <div className="relative">
                        <MapPin className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input 
                          id="company_address" 
                          className="pl-9"
                          value={settings.company_address} 
                          onChange={(e) => updateKey("company_address", e.target.value)} 
                          placeholder="Mumbai, Maharashtra, India"
                        />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {activeTab === "attendance" && (
              <Card className="border-0 shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Clock className="h-5 w-5 text-primary" />
                    Attendance & Shift Rules
                  </CardTitle>
                  <CardDescription>
                    Define default check-in timelines and attendance qualification rules.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="office_checkin_time">Standard Check-In Time</Label>
                      <Input 
                        id="office_checkin_time" 
                        type="time"
                        value={settings.office_checkin_time} 
                        onChange={(e) => updateKey("office_checkin_time", e.target.value)} 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="office_checkout_time">Standard Check-Out Time</Label>
                      <Input 
                        id="office_checkout_time" 
                        type="time"
                        value={settings.office_checkout_time} 
                        onChange={(e) => updateKey("office_checkout_time", e.target.value)} 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="office_grace_period" className="flex items-center gap-1.5">
                        Grace Period (Minutes)
                        <span title="Time in minutes allowed past Check-In before marked as late">
                          <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" />
                        </span>
                      </Label>
                      <Input 
                        id="office_grace_period" 
                        type="number"
                        min="0"
                        max="60"
                        value={settings.office_grace_period} 
                        onChange={(e) => updateKey("office_grace_period", e.target.value)} 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="full_day_hours">Min Hours for Full Day</Label>
                      <Input 
                        id="full_day_hours" 
                        type="number"
                        min="1"
                        max="24"
                        value={settings.full_day_hours} 
                        onChange={(e) => updateKey("full_day_hours", e.target.value)} 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="idle_threshold_minutes" className="flex items-center gap-1.5">
                        Idle Deduction Threshold (Minutes)
                        <span title="If mouse/keyboard has no activity for this many minutes, non-working time is deducted and reason is requested">
                          <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" />
                        </span>
                      </Label>
                      <Input
                        id="idle_threshold_minutes"
                        type="number"
                        min="1"
                        max="240"
                        value={settings.idle_threshold_minutes}
                        onChange={(e) => updateKey("idle_threshold_minutes", e.target.value)}
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-lg border p-3 md:col-span-2">
                      <div>
                        <div className="text-sm font-medium">Enable Mouse &amp; Activity Idle Monitoring</div>
                        <div className="text-xs text-muted-foreground">
                          Automatically pause/deduct working hours after {settings.idle_threshold_minutes || 120} min of inactivity and ask employee for reason.
                        </div>
                      </div>
                      <Switch
                        checked={settings.idle_monitoring_enabled !== "false"}
                        onCheckedChange={(checked) =>
                          updateKey("idle_monitoring_enabled", checked ? "true" : "false")
                        }
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {activeTab === "leaves" && (
              <Card className="border-0 shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <CalendarRange className="h-5 w-5 text-primary" />
                    Leave Allocation & Approval Policy
                  </CardTitle>
                  <CardDescription>
                    Configure annual leave quotas and automated approval workflows.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="annual_casual_leaves">Annual Casual Leaves</Label>
                      <Input 
                        id="annual_casual_leaves" 
                        type="number"
                        min="0"
                        value={settings.annual_casual_leaves} 
                        onChange={(e) => updateKey("annual_casual_leaves", e.target.value)} 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="annual_sick_leaves">Annual Sick Leaves</Label>
                      <Input 
                        id="annual_sick_leaves" 
                        type="number"
                        min="0"
                        value={settings.annual_sick_leaves} 
                        onChange={(e) => updateKey("annual_sick_leaves", e.target.value)} 
                      />
                    </div>

                    <div className="col-span-1 md:col-span-2 flex items-center justify-between p-4 rounded-lg border bg-muted/40">
                      <div className="space-y-0.5">
                        <Label className="text-base font-semibold">Auto-Approve Employee Leaves</Label>
                        <p className="text-sm text-muted-foreground">
                          Skip HR/Admin reviews and approve employee leaves instantly upon submission.
                        </p>
                      </div>
                      <Switch 
                        checked={settings.auto_approve_leaves === "true"} 
                        onCheckedChange={(checked) => updateKey("auto_approve_leaves", checked ? "true" : "false")} 
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {activeTab === "payroll" && (
              <Card className="border-0 shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Calculator className="h-5 w-5 text-primary" />Payroll defaults</CardTitle>
                  <CardDescription>Configure defaults used when HR generates a salary slip. Values can be overridden per slip.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="flex items-center justify-between rounded-lg border p-3"><Label>PF enabled</Label><Switch checked={settings.payroll_pf_enabled === "true"} onCheckedChange={(checked) => updateKey("payroll_pf_enabled", checked ? "true" : "false")} /></div>
                    <div className="space-y-1.5"><Label>PF employee contribution %</Label><Input type="number" min="0" step="0.01" value={settings.payroll_pf_employee_percentage} onChange={(e) => updateKey("payroll_pf_employee_percentage", e.target.value)} /></div>
                    <div className="space-y-1.5"><Label>PF employer contribution %</Label><Input type="number" min="0" step="0.01" value={settings.payroll_pf_employer_percentage} onChange={(e) => updateKey("payroll_pf_employer_percentage", e.target.value)} /></div>
                    <div className="space-y-1.5"><Label>PF wage ceiling</Label><Input type="number" min="0" step="0.01" value={settings.payroll_pf_wage_ceiling} onChange={(e) => updateKey("payroll_pf_wage_ceiling", e.target.value)} /></div>
                    <div className="flex items-center justify-between rounded-lg border p-3"><Label>ESI enabled</Label><Switch checked={settings.payroll_esi_enabled === "true"} onCheckedChange={(checked) => updateKey("payroll_esi_enabled", checked ? "true" : "false")} /></div>
                    <div className="space-y-1.5"><Label>ESI employee contribution %</Label><Input type="number" min="0" step="0.01" value={settings.payroll_esi_employee_percentage} onChange={(e) => updateKey("payroll_esi_employee_percentage", e.target.value)} /></div>
                    <div className="space-y-1.5"><Label>ESI employer contribution %</Label><Input type="number" min="0" step="0.01" value={settings.payroll_esi_employer_percentage} onChange={(e) => updateKey("payroll_esi_employer_percentage", e.target.value)} /></div>
                    <div className="space-y-1.5"><Label>Default HRA %</Label><Input type="number" min="0" step="0.01" value={settings.payroll_hra_percentage} onChange={(e) => updateKey("payroll_hra_percentage", e.target.value)} /></div>
                    <div className="flex items-center justify-between rounded-lg border p-3"><Label>Professional tax enabled</Label><Switch checked={settings.payroll_professional_tax_enabled === "true"} onCheckedChange={(checked) => updateKey("payroll_professional_tax_enabled", checked ? "true" : "false")} /></div>
                    <div className="space-y-1.5"><Label>Default professional tax</Label><Input type="number" min="0" step="0.01" value={settings.payroll_professional_tax} onChange={(e) => updateKey("payroll_professional_tax", e.target.value)} /></div>
                    <div className="flex items-center justify-between rounded-lg border p-3"><Label>TDS enabled</Label><Switch checked={settings.payroll_tds_enabled === "true"} onCheckedChange={(checked) => updateKey("payroll_tds_enabled", checked ? "true" : "false")} /></div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 border-t pt-5 md:grid-cols-2">
                    <div className="space-y-1.5"><Label>Company website</Label><Input value={settings.payroll_company_website} onChange={(e) => updateKey("payroll_company_website", e.target.value)} /></div>
                    <div className="space-y-1.5"><Label>Authorized person</Label><Input value={settings.payroll_authorized_person} onChange={(e) => updateKey("payroll_authorized_person", e.target.value)} /></div>
                    <div className="space-y-1.5"><Label>Authorized designation</Label><Input value={settings.payroll_authorized_designation} onChange={(e) => updateKey("payroll_authorized_designation", e.target.value)} /></div>
                  </div>
                </CardContent>
              </Card>
            )}

            {activeTab === "system" && (
              <Card className="border-0 shadow-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Settings2 className="h-5 w-5 text-primary" />
                    System Preferences
                  </CardTitle>
                  <CardDescription>
                    Manage general system-wide actions and notification rules.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 rounded-lg border bg-muted/40">
                      <div className="space-y-0.5">
                        <Label className="text-base font-semibold">Send Email Notifications</Label>
                        <p className="text-sm text-muted-foreground">
                          Automate system email alerts for tasks, leaves, and announcements.
                        </p>
                      </div>
                      <Switch 
                        checked={settings.email_alerts === "true"} 
                        onCheckedChange={(checked) => updateKey("email_alerts", checked ? "true" : "false")} 
                      />
                    </div>

                    <div className={`p-5 rounded-xl border transition-all duration-200 ${
                      settings.maintenance_mode === "true" 
                        ? "border-amber-500/40 bg-amber-500/5 dark:bg-amber-950/20" 
                        : "border-border bg-card"
                    }`}>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1.5 flex-1">
                          <div className="flex items-center gap-2.5">
                            <span className="text-base font-semibold text-foreground flex items-center gap-2">
                              <ShieldAlert className={`h-5 w-5 ${
                                settings.maintenance_mode === "true" ? "text-amber-600" : "text-muted-foreground"
                              }`} />
                              Maintenance Mode
                            </span>
                            {settings.maintenance_mode === "true" ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-600 animate-ping" />
                                Active (Offline)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700">
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                Operational (Online)
                              </span>
                            )}
                          </div>
                          
                          <p className="text-sm text-muted-foreground leading-relaxed max-w-xl">
                            {settings.maintenance_mode === "true" ? (
                              <span className="text-amber-800 dark:text-amber-300 font-medium">
                                The system is currently taken offline for maintenance. Non-administrator logins (Employees & HR) are blocked, and active users are redirected to the maintenance notice page.
                              </span>
                            ) : (
                              <span>
                                Temporarily take the system offline for updates or database maintenance. When enabled, only Administrators can log in.
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-3 sm:self-center shrink-0">
                          <Button
                            type="button"
                            variant={settings.maintenance_mode === "true" ? "destructive" : "outline"}
                            size="sm"
                            disabled={togglingMaintenance}
                            onClick={() => handleToggleMaintenance(settings.maintenance_mode !== "true")}
                            className="font-medium text-xs"
                          >
                            {togglingMaintenance ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                                Updating...
                              </>
                            ) : settings.maintenance_mode === "true" ? (
                              "Deactivate Now"
                            ) : (
                              "Activate Now"
                            )}
                          </Button>
                          <Switch 
                            checked={settings.maintenance_mode === "true"} 
                            disabled={togglingMaintenance}
                            onCheckedChange={(checked) => handleToggleMaintenance(checked)} 
                          />
                        </div>
                      </div>

                      {settings.maintenance_mode === "true" && (
                        <div className="mt-4 pt-3 border-t border-amber-500/20 text-xs text-amber-700 dark:text-amber-400 flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>Tip: You can continue working safely as an administrator while maintenance is in progress.</span>
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Form Action Controls */}
            <div className="flex items-center gap-4 pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4 mr-2" />
                    Save Settings
                  </>
                )}
              </Button>
            </div>
            
          </form>
        </div>
      </div>
    </div>
  );
}
