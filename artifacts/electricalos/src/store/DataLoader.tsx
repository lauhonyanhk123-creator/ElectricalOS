import { useEffect, useState } from "react";
import {
  getGetClientsQueryKey,
  getGetInvoicesQueryKey,
  getGetQuotesQueryKey,
  getGetRateBookQueryKey,
  getGetSubcontractorsQueryKey,
  useGetClients,
  useGetJobs,
  useGetCertificates,
  useGetQuotes,
  useGetInvoices,
  useGetSubcontractors,
  useGetDocuments,
  useGetSchedule,
  useGetEquipment,
  useGetRams,
  useGetRateBook,
} from "@workspace/api-client-react";
import { useApp } from "./AppContext";
import {
  toCisReturn,
  toClient,
  toJob,
  toCertificate,
  toQuote,
  toInvoice,
  toSubcontractor,
  toDocument,
  toScheduleEntry,
  toEquipment,
  toRamsRecord,
  toRateBookEntry,
  toTimesheet,
  toPurchaseOrder,
} from "../lib/apiTransforms";
import { useRole } from "../hooks/useRole";
import { toast } from "sonner";

const BASE = (import.meta.env.BASE_URL ?? "").replace(/\/$/, "");

async function loadRows(
  path: string,
  label: string,
  onError?: (msg: string) => void,
): Promise<Record<string, unknown>[] | null> {
  try {
    const res = await fetch(`${BASE}${path}`);
    // 401/403 mean the current role isn't permitted this dataset (e.g. an
    // electrician hitting a manager-gated endpoint) - expected, skip silently.
    if (res.status === 401 || res.status === 403) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? (data as Record<string, unknown>[]) : null;
  } catch (err) {
    console.error(`Failed to load ${label}:`, err);
    onError?.(`Couldn't load ${label}`);
    toast.error(`Couldn't load ${label}`, { id: `dataload-${path}` });
    return null;
  }
}

export function DataLoader() {
  const { dispatch } = useApp();
  const role = useRole();
  const canManage = role === "admin" || role === "manager";

  const {
    data: clients,
    isLoading: clientsLoading,
    isError: clientsError,
  } = useGetClients({
    query: { queryKey: getGetClientsQueryKey(), enabled: canManage },
  });
  const {
    data: jobs,
    isLoading: jobsLoading,
    isError: jobsError,
  } = useGetJobs();
  const { data: certificates, isError: certsError } = useGetCertificates();
  const {
    data: quotes,
    isLoading: quotesLoading,
    isError: quotesError,
  } = useGetQuotes({
    query: { queryKey: getGetQuotesQueryKey(), enabled: canManage },
  });
  const {
    data: invoices,
    isLoading: invoicesLoading,
    isError: invoicesError,
  } = useGetInvoices({
    query: { queryKey: getGetInvoicesQueryKey(), enabled: canManage },
  });
  const { data: subcontractors } = useGetSubcontractors({
    query: { queryKey: getGetSubcontractorsQueryKey(), enabled: canManage },
  });
  const { data: documents, isError: docsError } = useGetDocuments();
  const { data: schedule, isError: schedError } = useGetSchedule();
  const { data: equipment, isError: equipError } = useGetEquipment();
  const { data: rams, isError: ramsError } = useGetRams();
  const { data: rateBook } = useGetRateBook({
    query: { queryKey: getGetRateBookQueryKey(), enabled: canManage },
  });

  useEffect(() => {
    if (clients)
      dispatch({ type: "INIT_CLIENTS", clients: clients.map(toClient) });
  }, [clients, dispatch]);

  useEffect(() => {
    if (jobs) dispatch({ type: "INIT_JOBS", jobs: jobs.map(toJob) });
  }, [jobs, dispatch]);

  useEffect(() => {
    if (certificates)
      dispatch({
        type: "INIT_CERTIFICATES",
        certificates: certificates.map(toCertificate),
      });
  }, [certificates, dispatch]);

  useEffect(() => {
    if (quotes) dispatch({ type: "INIT_QUOTES", quotes: quotes.map(toQuote) });
  }, [quotes, dispatch]);

  useEffect(() => {
    if (invoices)
      dispatch({ type: "INIT_INVOICES", invoices: invoices.map(toInvoice) });
  }, [invoices, dispatch]);

  useEffect(() => {
    if (subcontractors)
      dispatch({
        type: "INIT_SUBCONTRACTORS",
        subcontractors: subcontractors.map(toSubcontractor),
      });
  }, [subcontractors, dispatch]);

  useEffect(() => {
    if (documents)
      dispatch({
        type: "INIT_DOCUMENTS",
        documents: documents.map(toDocument),
      });
  }, [documents, dispatch]);

  useEffect(() => {
    if (schedule)
      dispatch({
        type: "INIT_SCHEDULE",
        schedule: schedule.map(toScheduleEntry),
      });
  }, [schedule, dispatch]);

  useEffect(() => {
    if (equipment)
      dispatch({
        type: "INIT_EQUIPMENT",
        equipment: equipment.map(toEquipment),
      });
  }, [equipment, dispatch]);

  useEffect(() => {
    if (rams) dispatch({ type: "INIT_RAMS", rams: rams.map(toRamsRecord) });
  }, [rams, dispatch]);

  useEffect(() => {
    if (rateBook)
      dispatch({
        type: "INIT_RATE_BOOK",
        rateBook: rateBook.map(toRateBookEntry),
      });
  }, [rateBook, dispatch]);

  useEffect(() => {
    const coreLoading = canManage
      ? clientsLoading || jobsLoading || quotesLoading || invoicesLoading
      : jobsLoading;
    if (!coreLoading) {
      dispatch({ type: "SET_LOADED" });
    }
  }, [
    canManage,
    clientsLoading,
    jobsLoading,
    quotesLoading,
    invoicesLoading,
    dispatch,
  ]);

  const [secondaryError, setSecondaryError] = useState<string | null>(null);

  useEffect(() => {
    const hasCoreError =
      jobsError ||
      certsError ||
      docsError ||
      schedError ||
      equipError ||
      ramsError ||
      (canManage && (clientsError || quotesError || invoicesError));
    const message = hasCoreError
      ? "Some workspace records could not be loaded. Check your connection and refresh."
      : secondaryError;
    dispatch({
      type: "SET_LOAD_ERROR",
      error: message,
    });
  }, [
    canManage,
    jobsError,
    certsError,
    docsError,
    schedError,
    equipError,
    ramsError,
    clientsError,
    quotesError,
    invoicesError,
    secondaryError,
    dispatch,
  ]);

  useEffect(() => {
    if (!canManage) return;
    let active = true;
    loadRows("/api/purchase-orders", "purchase orders", (msg) => {
      if (active) setSecondaryError(msg);
    }).then((rows) => {
      if (active && rows)
        dispatch({
          type: "INIT_PURCHASE_ORDERS",
          purchaseOrders: rows.map(toPurchaseOrder),
        });
    });
    return () => {
      active = false;
    };
  }, [canManage, dispatch]);

  useEffect(() => {
    let active = true;
    loadRows("/api/timesheets", "timesheets", (msg) => {
      if (active) setSecondaryError(msg);
    }).then((rows) => {
      if (active && rows)
        dispatch({
          type: "INIT_TIMESHEETS",
          timesheets: rows.map(toTimesheet),
        });
    });
    return () => {
      active = false;
    };
  }, [dispatch]);

  useEffect(() => {
    if (!canManage) return;
    let active = true;
    loadRows("/api/cis/returns", "CIS returns", (msg) => {
      if (active) setSecondaryError(msg);
    }).then((rows) => {
      if (active && rows)
        dispatch({
          type: "INIT_CIS_RETURNS",
          cisReturns: rows.map(toCisReturn),
        });
    });
    return () => {
      active = false;
    };
  }, [canManage, dispatch]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${BASE}/api/settings/company`);
        if (res.status === 401 || res.status === 403) return;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        // Only merge a real settings object. A non-200 body is often
        // { error: ... }, which must not be treated as settings.
        if (data && typeof data === "object" && !Array.isArray(data)) {
          dispatch({ type: "INIT_SETTINGS", settings: data });
        }
      } catch (err) {
        console.error("Failed to load company settings:", err);
        toast.error("Couldn't load company settings", { id: "dataload-error" });
      }
    })();
  }, [dispatch]);

  return null;
}
