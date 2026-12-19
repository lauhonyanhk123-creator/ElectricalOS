import {
  Document,
  Page,
  Text,
  View,
  Image,
  StyleSheet,
} from "@react-pdf/renderer";
import type { Certificate } from "../../types";

const S = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    backgroundColor: "#ffffff",
    paddingHorizontal: 44,
    paddingVertical: 44,
    fontSize: 9.5,
    color: "#0f172a",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 24,
  },
  logo: {
    fontSize: 17,
    fontFamily: "Helvetica-Bold",
    color: "#0f172a",
    letterSpacing: 1,
  },
  logoSub: { fontSize: 8, color: "#52525b", marginTop: 3 },
  logoImage: { maxWidth: 130, maxHeight: 44, marginBottom: 6 },
  schemePill: {
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: "#e0f2fe",
    borderLeftWidth: 3,
    borderLeftColor: "#0284c7",
    alignSelf: "flex-start",
  },
  schemeText: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    color: "#0369a1",
  },
  certTitle: {
    fontSize: 18,
    fontFamily: "Helvetica-Bold",
    color: "#0f172a",
    textAlign: "right",
  },
  certNum: {
    fontSize: 11,
    fontFamily: "Courier-Bold",
    color: "#0284c7",
    textAlign: "right",
    marginTop: 4,
  },
  divider: { height: 1, backgroundColor: "#e4e4e7", marginVertical: 14 },
  row: { flexDirection: "row", gap: 18, marginBottom: 14 },
  col: { flex: 1 },
  box: {
    borderWidth: 1,
    borderColor: "#e4e4e7",
    backgroundColor: "#fafafa",
    padding: 10,
    marginBottom: 12,
  },
  label: {
    fontSize: 7,
    fontFamily: "Helvetica-Bold",
    color: "#52525b",
    textTransform: "uppercase",
    letterSpacing: 0.7,
    marginBottom: 3,
  },
  value: { fontSize: 9.5, color: "#0f172a" },
  valueMono: { fontSize: 9.5, color: "#0f172a", fontFamily: "Courier" },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#f4f4f5",
    padding: "7 10",
  },
  tableHeaderText: {
    fontSize: 7,
    fontFamily: "Helvetica-Bold",
    color: "#52525b",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  tableRow: {
    flexDirection: "row",
    padding: "8 10",
    borderBottomWidth: 1,
    borderBottomColor: "#ececee",
  },
  tableCell: { fontSize: 8.5, color: "#0f172a" },
  footer: {
    position: "absolute",
    bottom: 28,
    left: 44,
    right: 44,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#e4e4e7",
    paddingTop: 8,
  },
  footerText: { fontSize: 7, color: "#6b7280", fontFamily: "Courier" },
});

const CERT_TITLES: Record<string, string> = {
  eic: "ELECTRICAL INSTALLATION CERTIFICATE (BS 7671)",
  meiwc: "MINOR ELECTRICAL INSTALLATION WORKS CERTIFICATE",
  eicr: "ELECTRICAL INSTALLATION CONDITION REPORT (EICR)",
  bs5266: "EMERGENCY LIGHTING COMPLETION CERTIFICATE (BS 5266)",
  bs5839: "FIRE DETECTION & ALARM CERTIFICATE (BS 5839)",
  pat: "PORTABLE APPLIANCE TEST (PAT) REGISTER",
};

function fmtDate(s: string | null | undefined) {
  if (!s) return "—";
  try {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    return d.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return s;
  }
}

interface Props {
  certificate: Certificate;
  company?: Record<string, any>;
}

export function CertificatePDF({ certificate, company }: Props) {
  const companyName = String(company?.companyName || "ElectricalOS Ltd");
  const rawLogo = String(company?.companyLogo || "");
  const companyLogo = rawLogo.startsWith("data:image/svg") ? "" : rawLogo;
  const companyAddress = String(company?.address || "");
  const schemeBody = String(company?.schemeBody || "");
  const schemeRegNumber = String(company?.schemeRegNumber || "");
  const defaultQs = String(company?.qualifyingSupervisor || "");

  const outcomeColor =
    certificate.outcome === "unsatisfactory"
      ? "#b91c1c"
      : certificate.outcome === "satisfactory"
        ? "#15803d"
        : "#52525b";

  return (
    <Document title={`${certificate.cert_number}`} author={companyName}>
      <Page size="A4" style={[S.page, { paddingBottom: 56 }]}>
        <View style={S.header}>
          <View style={{ maxWidth: "56%" }}>
            {companyLogo ? (
              <Image style={S.logoImage} src={companyLogo} />
            ) : (
              <Text style={S.logo}>{companyName.toUpperCase()}</Text>
            )}
            {companyAddress ? (
              <Text style={S.logoSub}>{companyAddress}</Text>
            ) : null}
            {schemeBody ? (
              <View style={S.schemePill}>
                <Text style={S.schemeText}>
                  {schemeBody} Registered
                  {schemeRegNumber ? ` · Reg ${schemeRegNumber}` : ""}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={{ maxWidth: "42%", alignItems: "flex-end" }}>
            <Text style={S.certTitle}>
              {CERT_TITLES[certificate.type] ?? certificate.type.toUpperCase()}
            </Text>
            <Text style={S.certNum}>{certificate.cert_number}</Text>
            <View
              style={{
                marginTop: 6,
                paddingHorizontal: 8,
                paddingVertical: 3,
                backgroundColor: outcomeColor,
              }}
            >
              <Text
                style={{
                  color: "#ffffff",
                  fontSize: 8,
                  fontFamily: "Helvetica-Bold",
                  textTransform: "uppercase",
                }}
              >
                OUTCOME: {certificate.outcome} · {certificate.status}
              </Text>
            </View>
          </View>
        </View>

        <View style={S.divider} />

        <View style={S.row}>
          <View style={S.col}>
            <Text style={S.label}>Client</Text>
            <Text style={S.value}>{certificate.client_name ?? "—"}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.label}>Installation / Site Address</Text>
            <Text style={S.value}>{certificate.site_address ?? "—"}</Text>
          </View>
          <View style={S.col}>
            <Text style={S.label}>Linked Job</Text>
            <Text style={S.valueMono}>
              {certificate.job_number ?? "—"}
              {certificate.job_title ? ` · ${certificate.job_title}` : ""}
            </Text>
          </View>
        </View>

        <View style={S.box}>
          <View style={{ flexDirection: "row", gap: 14, marginBottom: 10 }}>
            <View style={S.col}>
              <Text style={S.label}>Supply Type</Text>
              <Text style={S.value}>{certificate.supply_type ?? "—"}</Text>
            </View>
            <View style={S.col}>
              <Text style={S.label}>Earthing Arrangement</Text>
              <Text style={S.valueMono}>
                {certificate.earthing_arrangement ?? "—"}
              </Text>
            </View>
            <View style={S.col}>
              <Text style={S.label}>Ze (Ohms)</Text>
              <Text style={S.valueMono}>
                {certificate.ze_value != null
                  ? `${certificate.ze_value} Ω`
                  : "—"}
              </Text>
            </View>
            <View style={S.col}>
              <Text style={S.label}>PFC / Ipf (kA)</Text>
              <Text style={S.valueMono}>
                {certificate.pfc_value != null
                  ? `${certificate.pfc_value} kA`
                  : "—"}
              </Text>
            </View>
            <View style={S.col}>
              <Text style={S.label}>Circuits</Text>
              <Text style={S.valueMono}>
                {certificate.circuit_count != null
                  ? String(certificate.circuit_count)
                  : "—"}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 14 }}>
            <View style={S.col}>
              <Text style={S.label}>Inspection Date</Text>
              <Text style={S.valueMono}>
                {fmtDate(certificate.inspection_date)}
              </Text>
            </View>
            <View style={S.col}>
              <Text style={S.label}>Next Inspection Due</Text>
              <Text style={S.valueMono}>
                {fmtDate(certificate.next_inspection_date)}
              </Text>
            </View>
            <View style={S.col}>
              <Text style={S.label}>Inspector</Text>
              <Text style={S.value}>{certificate.inspector_name ?? "—"}</Text>
            </View>
            <View style={S.col}>
              <Text style={S.label}>Qualifying Supervisor</Text>
              <Text style={S.value}>
                {certificate.qs_name || defaultQs || "—"}
              </Text>
            </View>
          </View>
          {(certificate.type === "eic" || certificate.type === "meiwc") &&
            (certificate.designer_name || certificate.constructor_name) && (
              <View style={{ flexDirection: "row", gap: 14, marginTop: 10 }}>
                <View style={S.col}>
                  <Text style={S.label}>Designer (Design Declaration)</Text>
                  <Text style={S.value}>
                    {certificate.designer_name ?? "—"}
                  </Text>
                </View>
                <View style={S.col}>
                  <Text style={S.label}>Constructor (Construction)</Text>
                  <Text style={S.value}>
                    {certificate.constructor_name ?? "—"}
                  </Text>
                </View>
                <View style={S.col}>
                  <Text style={S.label}>Inspection & Testing</Text>
                  <Text style={S.value}>
                    {certificate.inspector_name ?? "—"}
                  </Text>
                </View>
              </View>
            )}
        </View>

        <View style={S.row}>
          <View style={S.col}>
            <Text style={S.label}>Calibrated Test Instrument</Text>
            <Text style={S.value}>
              {certificate.test_equipment_name ?? "—"}
              {certificate.test_equipment_serial
                ? ` (S/N: ${certificate.test_equipment_serial})`
                : ""}
            </Text>
          </View>
          <View style={S.col}>
            <Text style={S.label}>Building Regulations (Part P)</Text>
            <Text style={S.value}>
              {!certificate.part_p_notifiable
                ? "Not Part P Notifiable"
                : certificate.part_p_notified
                  ? `Notified (${certificate.part_p_ref || "Logged"}${certificate.part_p_notified_date ? ` · ${fmtDate(certificate.part_p_notified_date)}` : ""})`
                  : "Part P Notifiable — Notification Pending"}
            </Text>
          </View>
        </View>

        {(certificate.distribution_boards?.length ?? 0) > 0 && (
          <View style={{ marginBottom: 12 }}>
            <Text style={[S.label, { marginBottom: 4 }]}>
              Distribution Boards ({certificate.distribution_boards!.length})
            </Text>
            <View style={S.tableHeader}>
              <Text style={[S.tableHeaderText, { flex: 1.3 }]}>Board</Text>
              <Text style={[S.tableHeaderText, { flex: 1.5 }]}>Location</Text>
              <Text style={[S.tableHeaderText, { flex: 1.2 }]}>Phase</Text>
              <Text style={[S.tableHeaderText, { flex: 1.4 }]}>
                Main Switch
              </Text>
              <Text style={[S.tableHeaderText, { width: 52 }]}>Zdb (Ω)</Text>
              <Text style={[S.tableHeaderText, { width: 52 }]}>Ipf (kA)</Text>
            </View>
            {certificate.distribution_boards!.map((db, idx) => (
              <View key={db.id ?? idx} style={S.tableRow}>
                <Text
                  style={[
                    S.tableCell,
                    { flex: 1.3, fontFamily: "Helvetica-Bold" },
                  ]}
                >
                  {db.name}
                </Text>
                <Text style={[S.tableCell, { flex: 1.5 }]}>
                  {db.location || "—"}
                </Text>
                <Text style={[S.tableCell, { flex: 1.2 }]}>
                  {db.supply_phase || "—"}
                </Text>
                <Text style={[S.tableCell, { flex: 1.4 }]}>
                  {db.main_switch_type || "—"}
                  {db.main_switch_rating_a
                    ? ` (${db.main_switch_rating_a}A)`
                    : ""}
                </Text>
                <Text
                  style={[S.tableCell, { width: 52, fontFamily: "Courier" }]}
                >
                  {db.zdb_ohms != null ? String(db.zdb_ohms) : "—"}
                </Text>
                <Text
                  style={[S.tableCell, { width: 52, fontFamily: "Courier" }]}
                >
                  {db.ipf_ka != null ? String(db.ipf_ka) : "—"}
                </Text>
              </View>
            ))}
          </View>
        )}

        {(certificate.circuits?.length ?? 0) > 0 && (
          <View style={{ marginBottom: 12 }}>
            <Text style={[S.label, { marginBottom: 4 }]}>
              BS 7671 Schedule of Circuit Details & Test Results (
              {certificate.circuits!.length})
            </Text>
            <View style={S.tableHeader}>
              <Text style={[S.tableHeaderText, { width: 42 }]}>Cct</Text>
              <Text style={[S.tableHeaderText, { flex: 1.8 }]}>
                Description
              </Text>
              <Text style={[S.tableHeaderText, { width: 52 }]}>OCPD</Text>
              <Text style={[S.tableHeaderText, { width: 46 }]}>Max Zs</Text>
              <Text style={[S.tableHeaderText, { width: 44 }]}>R1+R2</Text>
              <Text style={[S.tableHeaderText, { width: 46 }]}>IR L-E</Text>
              <Text style={[S.tableHeaderText, { width: 46 }]}>Meas Zs</Text>
              <Text style={[S.tableHeaderText, { width: 44 }]}>RCD ms</Text>
              <Text style={[S.tableHeaderText, { width: 38 }]}>Res</Text>
            </View>
            {certificate.circuits!.map((c, idx) => (
              <View key={c.id ?? idx} style={S.tableRow}>
                <Text
                  style={[
                    S.tableCell,
                    { width: 42, fontFamily: "Courier-Bold" },
                  ]}
                >
                  {c.board_name ? `${c.board_name}/` : ""}
                  {c.circuit_ref}
                </Text>
                <Text style={[S.tableCell, { flex: 1.8 }]}>
                  {c.description}
                </Text>
                <Text
                  style={[S.tableCell, { width: 52, fontFamily: "Courier" }]}
                >
                  {c.ocpd_type || ""}
                  {c.ocpd_rating_a != null ? ` ${c.ocpd_rating_a}A` : "—"}
                </Text>
                <Text
                  style={[S.tableCell, { width: 46, fontFamily: "Courier" }]}
                >
                  {c.max_zs_ohms != null ? String(c.max_zs_ohms) : "—"}
                </Text>
                <Text
                  style={[S.tableCell, { width: 44, fontFamily: "Courier" }]}
                >
                  {c.r1_plus_r2_ohms != null ? String(c.r1_plus_r2_ohms) : "—"}
                </Text>
                <Text
                  style={[S.tableCell, { width: 46, fontFamily: "Courier" }]}
                >
                  {c.ir_live_earth_mohm || "—"}
                </Text>
                <Text
                  style={[S.tableCell, { width: 46, fontFamily: "Courier" }]}
                >
                  {c.measured_zs_ohms != null
                    ? String(c.measured_zs_ohms)
                    : "—"}
                </Text>
                <Text
                  style={[S.tableCell, { width: 44, fontFamily: "Courier" }]}
                >
                  {c.rcd_trip_ms != null ? String(c.rcd_trip_ms) : "—"}
                </Text>
                <Text
                  style={[
                    S.tableCell,
                    {
                      width: 38,
                      fontFamily: "Helvetica-Bold",
                      textTransform: "uppercase",
                      color: c.result === "fail" ? "#b91c1c" : "#0f172a",
                    },
                  ]}
                >
                  {c.result || "—"}
                </Text>
              </View>
            ))}
          </View>
        )}

        {(certificate.schedules?.length ?? 0) > 0 && (
          <View style={{ marginBottom: 12 }}>
            <Text style={[S.label, { marginBottom: 4 }]}>
              Inspection & Test Schedule ({certificate.schedules!.length})
            </Text>
            <View style={S.tableHeader}>
              <Text style={[S.tableHeaderText, { width: 52 }]}>Ref</Text>
              <Text style={[S.tableHeaderText, { flex: 1.4 }]}>Location</Text>
              <Text style={[S.tableHeaderText, { flex: 1.4 }]}>
                Item / Device
              </Text>
              <Text style={[S.tableHeaderText, { flex: 1.4 }]}>
                Test / Reading
              </Text>
              <Text style={[S.tableHeaderText, { width: 48 }]}>Status</Text>
            </View>
            {certificate.schedules!.map((item, idx) => (
              <View key={item.id ?? idx} style={S.tableRow}>
                <Text
                  style={[
                    S.tableCell,
                    { width: 52, fontFamily: "Courier-Bold" },
                  ]}
                >
                  {item.ref}
                </Text>
                <Text style={[S.tableCell, { flex: 1.4 }]}>
                  {item.location}
                </Text>
                <Text style={[S.tableCell, { flex: 1.4 }]}>
                  {item.item_type || "—"}
                </Text>
                <Text style={[S.tableCell, { flex: 1.4 }]}>
                  {[item.test_detail, item.reading]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </Text>
                <Text
                  style={[
                    S.tableCell,
                    {
                      width: 48,
                      fontFamily: "Helvetica-Bold",
                      textTransform: "uppercase",
                      color: item.status === "fail" ? "#b91c1c" : "#0f172a",
                    },
                  ]}
                >
                  {item.status || "—"}
                </Text>
              </View>
            ))}
          </View>
        )}

        <View style={{ marginTop: 4 }}>
          <Text style={[S.label, { marginBottom: 6 }]}>
            Observations & Classification Codes (C1: {certificate.c1_count} ·
            C2: {certificate.c2_count} · C3: {certificate.c3_count} · FI:{" "}
            {certificate.fi_count})
          </Text>
          <View style={S.tableHeader}>
            <Text style={[S.tableHeaderText, { width: 42 }]}>Code</Text>
            <Text style={[S.tableHeaderText, { flex: 1.4 }]}>Location</Text>
            <Text style={[S.tableHeaderText, { flex: 2.6 }]}>Observation</Text>
            <Text style={[S.tableHeaderText, { width: 64 }]}>Reg Ref</Text>
            <Text style={[S.tableHeaderText, { flex: 1.8 }]}>
              Recommendation
            </Text>
          </View>
          {certificate.observations.length === 0 ? (
            <View style={S.tableRow}>
              <Text style={[S.tableCell, { color: "#52525b" }]}>
                No departures or unsatisfactory observations recorded.
              </Text>
            </View>
          ) : (
            certificate.observations.map((obs, idx) => (
              <View key={idx} style={S.tableRow}>
                <Text
                  style={[
                    S.tableCell,
                    {
                      width: 42,
                      fontFamily: "Courier-Bold",
                      color:
                        obs.code === "C1" || obs.code === "C2"
                          ? "#b91c1c"
                          : "#0f172a",
                    },
                  ]}
                >
                  {obs.code}
                </Text>
                <Text style={[S.tableCell, { flex: 1.4 }]}>
                  {obs.location || "—"}
                </Text>
                <Text style={[S.tableCell, { flex: 2.6 }]}>{obs.item}</Text>
                <Text
                  style={[S.tableCell, { width: 64, fontFamily: "Courier" }]}
                >
                  {obs.regulation || "—"}
                </Text>
                <Text style={[S.tableCell, { flex: 1.8 }]}>
                  {obs.recommendation || "—"}
                </Text>
              </View>
            ))
          )}
        </View>

        {certificate.extent_and_limitations ? (
          <View style={[S.box, { marginTop: 14 }]}>
            <Text style={S.label}>Extent & Limitations</Text>
            <Text style={S.value}>{certificate.extent_and_limitations}</Text>
          </View>
        ) : null}

        {certificate.notes ? (
          <View style={[S.box, { marginTop: 10 }]}>
            <Text style={S.label}>Inspector Notes</Text>
            <Text style={S.value}>{certificate.notes}</Text>
          </View>
        ) : null}

        <View
          style={{
            marginTop: 18,
            paddingTop: 12,
            borderTopWidth: 1,
            borderTopColor: "#cbd5e1",
            flexDirection: "row",
            gap: 16,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={S.label}>Inspector / Tester</Text>
            <Text style={S.value}>
              {certificate.inspector_name || "____________________"}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={S.label}>Qualifying Supervisor</Text>
            <Text style={S.value}>
              {certificate.qs_name || defaultQs || "____________________"}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={S.label}>Date Issued</Text>
            <Text style={S.value}>{fmtDate(certificate.inspection_date)}</Text>
          </View>
        </View>

        <View style={S.footer} fixed>
          <Text style={S.footerText}>
            {companyName}
            {schemeBody ? ` · ${schemeBody}` : ""}
            {schemeRegNumber ? ` ${schemeRegNumber}` : ""}
          </Text>
          <Text style={S.footerText}>
            {certificate.type === "bs5266"
              ? "BS 5266-1 Emergency Lighting"
              : certificate.type === "bs5839"
                ? "BS 5839 Fire Detection & Alarm"
                : certificate.type === "pat"
                  ? "IET CoP 5th Ed (ISITEE / PAT)"
                  : "BS 7671:2018+A2:2022+A3:2024"}{" "}
            · Generated {fmtDate(new Date().toISOString())}
          </Text>
          <Text
            style={S.footerText}
            render={({ pageNumber, totalPages }) =>
              `Page ${pageNumber} of ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}
