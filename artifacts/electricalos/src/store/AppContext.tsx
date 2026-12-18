import { createContext, useContext, useReducer, type ReactNode } from "react";
import type {
  Job,
  Certificate,
  Quote,
  Invoice,
  Client,
  Subcontractor,
  Document,
  ScheduleEntry,
  Equipment,
  RamsRecord,
  CISReturn,
  Timesheet,
  PurchaseOrder,
  RateBookEntry,
} from "../types";

export interface CompanySettings {
  companyName: string;
  companyLogo: string;
  companyNumber: string;
  vatNumber: string;
  utrNumber: string;
  cisUtr: string;
  cisReference: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  invoicePrefix: string;
  quotePrefix: string;
  jobPrefix: string;
  paymentTerms: string;
  defaultVatRate: number;
  quoteTerms: string;
  invoiceTerms: string;
  schemeBody: string;
  schemeRegNumber: string;
  qualifyingSupervisor: string;
  partPEnrolled: boolean;
  bankName: string;
  sortCode: string;
  accountNumber: string;
  taxYearStart: string;
  filingReminderDays: string;
}

export const DEFAULT_SETTINGS: CompanySettings = {
  companyName: "ElectricalOS Ltd",
  companyLogo: "",
  companyNumber: "",
  vatNumber: "",
  utrNumber: "",
  cisUtr: "",
  cisReference: "",
  address: "",
  phone: "",
  email: "",
  website: "",
  invoicePrefix: "INV",
  quotePrefix: "QT",
  jobPrefix: "EL",
  paymentTerms: "30 days",
  defaultVatRate: 0.2,
  quoteTerms: "",
  invoiceTerms: "",
  schemeBody: "NICEIC",
  schemeRegNumber: "",
  qualifyingSupervisor: "",
  partPEnrolled: true,
  bankName: "",
  sortCode: "",
  accountNumber: "",
  taxYearStart: "6 April",
  filingReminderDays: "5",
};

export interface AppState {
  jobs: Job[];
  certificates: Certificate[];
  quotes: Quote[];
  invoices: Invoice[];
  clients: Client[];
  subcontractors: Subcontractor[];
  documents: Document[];
  schedule: ScheduleEntry[];
  equipment: Equipment[];
  rams: RamsRecord[];
  cisReturns: CISReturn[];
  rateBook: RateBookEntry[];
  timesheets: Timesheet[];
  purchaseOrders: PurchaseOrder[];
  settings: CompanySettings;
  settingsLoaded: boolean;
  isLoading: boolean;
  loadError: string | null;
}

export type AppAction =
  | { type: "SET_LOADED" }
  | { type: "SET_LOAD_ERROR"; error: string | null }
  | { type: "INIT_JOBS"; jobs: Job[] }
  | { type: "INIT_CERTIFICATES"; certificates: Certificate[] }
  | { type: "INIT_QUOTES"; quotes: Quote[] }
  | { type: "INIT_INVOICES"; invoices: Invoice[] }
  | { type: "INIT_CLIENTS"; clients: Client[] }
  | { type: "INIT_SUBCONTRACTORS"; subcontractors: Subcontractor[] }
  | { type: "INIT_DOCUMENTS"; documents: Document[] }
  | { type: "INIT_SCHEDULE"; schedule: ScheduleEntry[] }
  | { type: "INIT_EQUIPMENT"; equipment: Equipment[] }
  | { type: "INIT_RAMS"; rams: RamsRecord[] }
  | { type: "INIT_RATE_BOOK"; rateBook: RateBookEntry[] }
  | { type: "ADD_RATE_BOOK"; entry: RateBookEntry }
  | { type: "UPDATE_RATE_BOOK"; id: string; updates: Partial<RateBookEntry> }
  | { type: "REMOVE_RATE_BOOK"; id: string }
  | { type: "INIT_CIS_RETURNS"; cisReturns: CISReturn[] }
  | { type: "INIT_TIMESHEETS"; timesheets: Timesheet[] }
  | { type: "INIT_SETTINGS"; settings: Partial<CompanySettings> }
  | { type: "ADD_TIMESHEET"; timesheet: Timesheet }
  | { type: "UPDATE_TIMESHEET"; id: string; updates: Partial<Timesheet> }
  | { type: "REMOVE_TIMESHEET"; id: string }
  | { type: "INIT_PURCHASE_ORDERS"; purchaseOrders: PurchaseOrder[] }
  | { type: "ADD_PURCHASE_ORDER"; order: PurchaseOrder }
  | {
      type: "UPDATE_PURCHASE_ORDER";
      id: string;
      updates: Partial<PurchaseOrder>;
    }
  | { type: "REMOVE_PURCHASE_ORDER"; id: string }
  | { type: "ADD_JOB"; job: Job }
  | { type: "UPDATE_JOB"; id: string; updates: Partial<Job> }
  | { type: "REMOVE_JOB"; id: string }
  | { type: "ADD_CERTIFICATE"; certificate: Certificate }
  | {
      type: "UPDATE_CERTIFICATE";
      id: string;
      updates: Partial<Certificate>;
    }
  | { type: "REMOVE_CERTIFICATE"; id: string }
  | { type: "ADD_QUOTE"; quote: Quote }
  | { type: "UPDATE_QUOTE"; id: string; updates: Partial<Quote> }
  | { type: "REMOVE_QUOTE"; id: string }
  | { type: "ADD_INVOICE"; invoice: Invoice }
  | { type: "UPDATE_INVOICE"; id: string; updates: Partial<Invoice> }
  | { type: "REMOVE_INVOICE"; id: string }
  | { type: "ADD_CLIENT"; client: Client }
  | { type: "UPDATE_CLIENT"; id: string; updates: Partial<Client> }
  | { type: "REMOVE_CLIENT"; id: string }
  | { type: "ADD_SUBCONTRACTOR"; sub: Subcontractor }
  | {
      type: "UPDATE_SUBCONTRACTOR";
      id: string;
      updates: Partial<Subcontractor>;
    }
  | { type: "REMOVE_SUBCONTRACTOR"; id: string }
  | { type: "ADD_DOCUMENT"; doc: Document }
  | { type: "UPDATE_DOCUMENT"; id: string; updates: Partial<Document> }
  | { type: "REMOVE_DOCUMENT"; id: string }
  | { type: "ADD_EQUIPMENT"; equipment: Equipment }
  | { type: "UPDATE_EQUIPMENT"; id: string; updates: Partial<Equipment> }
  | { type: "REMOVE_EQUIPMENT"; id: string }
  | { type: "ADD_RAMS"; rams: RamsRecord }
  | { type: "UPDATE_RAMS"; id: string; updates: Partial<RamsRecord> }
  | { type: "REMOVE_RAMS"; id: string }
  | { type: "ADD_SCHEDULE"; entry: ScheduleEntry }
  | { type: "UPDATE_SCHEDULE"; id: string; updates: Partial<ScheduleEntry> }
  | { type: "REMOVE_SCHEDULE"; id: string };

const initialState: AppState = {
  jobs: [],
  certificates: [],
  quotes: [],
  invoices: [],
  clients: [],
  subcontractors: [],
  documents: [],
  schedule: [],
  equipment: [],
  rams: [],
  cisReturns: [],
  rateBook: [],
  timesheets: [],
  purchaseOrders: [],
  settings: DEFAULT_SETTINGS,
  settingsLoaded: false,
  isLoading: true,
  loadError: null,
};

function reducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "SET_LOADED":
      return { ...state, isLoading: false };
    case "SET_LOAD_ERROR":
      return { ...state, loadError: action.error };
    case "INIT_JOBS":
      return { ...state, jobs: action.jobs };
    case "INIT_CERTIFICATES":
      return { ...state, certificates: action.certificates };
    case "INIT_QUOTES":
      return { ...state, quotes: action.quotes };
    case "INIT_INVOICES":
      return { ...state, invoices: action.invoices };
    case "INIT_CLIENTS":
      return { ...state, clients: action.clients };
    case "INIT_SUBCONTRACTORS":
      return { ...state, subcontractors: action.subcontractors };
    case "INIT_DOCUMENTS":
      return { ...state, documents: action.documents };
    case "INIT_SCHEDULE":
      return { ...state, schedule: action.schedule };
    case "INIT_EQUIPMENT":
      return { ...state, equipment: action.equipment };
    case "INIT_RAMS":
      return { ...state, rams: action.rams };
    case "INIT_RATE_BOOK":
      return { ...state, rateBook: action.rateBook };
    case "ADD_RATE_BOOK":
      return { ...state, rateBook: [...state.rateBook, action.entry] };
    case "UPDATE_RATE_BOOK":
      return {
        ...state,
        rateBook: state.rateBook.map((e) =>
          e.id === action.id ? { ...e, ...action.updates } : e,
        ),
      };
    case "REMOVE_RATE_BOOK":
      return {
        ...state,
        rateBook: state.rateBook.filter((e) => e.id !== action.id),
      };
    case "INIT_CIS_RETURNS":
      return { ...state, cisReturns: action.cisReturns };
    case "INIT_TIMESHEETS":
      return { ...state, timesheets: action.timesheets };
    case "INIT_SETTINGS":
      return {
        ...state,
        settings: { ...state.settings, ...action.settings },
        settingsLoaded: true,
      };
    case "ADD_TIMESHEET":
      return { ...state, timesheets: [action.timesheet, ...state.timesheets] };
    case "UPDATE_TIMESHEET":
      return {
        ...state,
        timesheets: state.timesheets.map((t) =>
          t.id === action.id ? { ...t, ...action.updates } : t,
        ),
      };
    case "REMOVE_TIMESHEET":
      return {
        ...state,
        timesheets: state.timesheets.filter((t) => t.id !== action.id),
      };
    case "INIT_PURCHASE_ORDERS":
      return { ...state, purchaseOrders: action.purchaseOrders };
    case "ADD_PURCHASE_ORDER":
      return {
        ...state,
        purchaseOrders: [action.order, ...state.purchaseOrders],
      };
    case "UPDATE_PURCHASE_ORDER":
      return {
        ...state,
        purchaseOrders: state.purchaseOrders.map((o) =>
          o.id === action.id ? { ...o, ...action.updates } : o,
        ),
      };
    case "REMOVE_PURCHASE_ORDER":
      return {
        ...state,
        purchaseOrders: state.purchaseOrders.filter((o) => o.id !== action.id),
      };
    case "ADD_JOB":
      return { ...state, jobs: [action.job, ...state.jobs] };
    case "UPDATE_JOB":
      return {
        ...state,
        jobs: state.jobs.map((j) =>
          j.id === action.id ? { ...j, ...action.updates } : j,
        ),
      };
    case "REMOVE_JOB":
      return { ...state, jobs: state.jobs.filter((j) => j.id !== action.id) };
    case "ADD_CERTIFICATE":
      return {
        ...state,
        certificates: [action.certificate, ...state.certificates],
      };
    case "UPDATE_CERTIFICATE":
      return {
        ...state,
        certificates: state.certificates.map((cert) =>
          cert.id === action.id ? { ...cert, ...action.updates } : cert,
        ),
      };
    case "REMOVE_CERTIFICATE":
      return {
        ...state,
        certificates: state.certificates.filter(
          (cert) => cert.id !== action.id,
        ),
      };
    case "ADD_QUOTE":
      return { ...state, quotes: [action.quote, ...state.quotes] };
    case "UPDATE_QUOTE":
      return {
        ...state,
        quotes: state.quotes.map((q) =>
          q.id === action.id ? { ...q, ...action.updates } : q,
        ),
      };
    case "REMOVE_QUOTE":
      return {
        ...state,
        quotes: state.quotes.filter((q) => q.id !== action.id),
      };
    case "ADD_INVOICE":
      return { ...state, invoices: [action.invoice, ...state.invoices] };
    case "UPDATE_INVOICE":
      return {
        ...state,
        invoices: state.invoices.map((i) =>
          i.id === action.id ? { ...i, ...action.updates } : i,
        ),
      };
    case "REMOVE_INVOICE":
      return {
        ...state,
        invoices: state.invoices.filter((i) => i.id !== action.id),
      };
    case "ADD_CLIENT":
      return { ...state, clients: [action.client, ...state.clients] };
    case "UPDATE_CLIENT":
      return {
        ...state,
        clients: state.clients.map((c) =>
          c.id === action.id ? { ...c, ...action.updates } : c,
        ),
      };
    case "REMOVE_CLIENT":
      return {
        ...state,
        clients: state.clients.filter((c) => c.id !== action.id),
      };
    case "ADD_SUBCONTRACTOR":
      return {
        ...state,
        subcontractors: [action.sub, ...state.subcontractors],
      };
    case "UPDATE_SUBCONTRACTOR":
      return {
        ...state,
        subcontractors: state.subcontractors.map((s) =>
          s.id === action.id ? { ...s, ...action.updates } : s,
        ),
      };
    case "REMOVE_SUBCONTRACTOR":
      return {
        ...state,
        subcontractors: state.subcontractors.filter((s) => s.id !== action.id),
      };
    case "ADD_DOCUMENT":
      return { ...state, documents: [action.doc, ...state.documents] };
    case "UPDATE_DOCUMENT":
      return {
        ...state,
        documents: state.documents.map((d) =>
          d.id === action.id ? { ...d, ...action.updates } : d,
        ),
      };
    case "REMOVE_DOCUMENT":
      return {
        ...state,
        documents: state.documents.filter((d) => d.id !== action.id),
      };
    case "ADD_EQUIPMENT":
      return { ...state, equipment: [action.equipment, ...state.equipment] };
    case "UPDATE_EQUIPMENT":
      return {
        ...state,
        equipment: state.equipment.map((eq) =>
          eq.id === action.id ? { ...eq, ...action.updates } : eq,
        ),
      };
    case "REMOVE_EQUIPMENT":
      return {
        ...state,
        equipment: state.equipment.filter((eq) => eq.id !== action.id),
      };
    case "ADD_RAMS":
      return { ...state, rams: [action.rams, ...state.rams] };
    case "UPDATE_RAMS":
      return {
        ...state,
        rams: state.rams.map((r) =>
          r.id === action.id ? { ...r, ...action.updates } : r,
        ),
      };
    case "REMOVE_RAMS":
      return { ...state, rams: state.rams.filter((r) => r.id !== action.id) };
    case "ADD_SCHEDULE":
      return { ...state, schedule: [action.entry, ...state.schedule] };
    case "UPDATE_SCHEDULE":
      return {
        ...state,
        schedule: state.schedule.map((s) =>
          s.id === action.id ? { ...s, ...action.updates } : s,
        ),
      };
    case "REMOVE_SCHEDULE":
      return {
        ...state,
        schedule: state.schedule.filter((s) => s.id !== action.id),
      };
    default:
      return state;
  }
}

interface AppContextValue {
  state: AppState;
  dispatch: React.Dispatch<AppAction>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  return (
    <AppContext.Provider value={{ state, dispatch }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
