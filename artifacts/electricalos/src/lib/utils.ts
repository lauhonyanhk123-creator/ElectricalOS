import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatCurrencyFull(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatDate(date: string | null | undefined): string {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateShort(date: string | null | undefined): string {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
}

export function daysUntil(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function daysOverdue(dateStr: string | null | undefined): number {
  if (!dateStr) return 0;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const due = new Date(dateStr);
  due.setHours(0, 0, 0, 0);
  const diff = Math.floor(
    (now.getTime() - due.getTime()) / (1000 * 60 * 60 * 24),
  );
  return Math.max(0, diff);
}

export function getMonday(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  return new Date(date.setDate(diff));
}

const JOB_TYPE_LABELS: Record<string, string> = {
  rewire: "Rewire",
  eicr: "EICR",
  consumer_unit: "Consumer Unit",
  ev_charging: "EV Charging",
  solar_pv: "Solar PV",
  commercial_fitout: "Commercial Fit-Out",
  lighting: "Lighting",
  fire_alarm: "Fire Alarm",
  emergency_lighting: "Emergency Lighting",
  testing_inspection: "Testing & Inspection",
  fault_finding: "Fault Finding",
  maintenance: "Maintenance",
  data_comms: "Data & Comms",
  switchgear: "Switchgear",
};

const SUPPLY_TYPE_LABELS: Record<string, string> = {
  single_phase_tn_c_s: "1-Phase TN-C-S (PME)",
  single_phase_tn_s: "1-Phase TN-S",
  three_phase_tn_c_s: "3-Phase TN-C-S (PME)",
  three_phase_tn_s: "3-Phase TN-S",
  tt: "TT Earth Electrode",
};

export function formatJobType(type: string | null | undefined): string {
  if (!type) return "—";
  return (
    JOB_TYPE_LABELS[type] ??
    type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function formatSupplyType(supply: string | null | undefined): string {
  if (!supply) return "—";
  return (
    SUPPLY_TYPE_LABELS[supply] ??
    supply.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  );
}
