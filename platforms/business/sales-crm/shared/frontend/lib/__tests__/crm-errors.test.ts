import { classifyCrmError, crmErrorMessage } from "../crm-errors";

describe("classifyCrmError", () => {
  it.each([
    [{ status: 401, message: "Unauthorized" }, "session"],
    [{ status: 403, message: "You do not have permission to perform this action.", code: "SALES_CRM_ACTION_REQUIRED" }, "forbidden"],
    [{ status: 404, message: "Lead not found" }, "not-found"],
    [{ status: 409, message: "The lead stage changed", code: "SALES_CRM_STAGE_CONFLICT" }, "conflict"],
    [{ status: 400, message: "Standard leads require: phone" }, "validation"],
    [{ status: 501, message: "Not yet", code: "SALES_CRM_REQUIREMENT_CAPTURE_PENDING" }, "pending-feature"],
    [{ status: 500, message: "Internal server error" }, "server"],
    [{ status: 503, message: "busy" }, "server"],
  ])("%j is %s", (error, kind) => {
    expect(classifyCrmError(error).kind).toBe(kind);
  });

  it("an error that never reached the server is a network failure, with a plain message", () => {
    const e = classifyCrmError(Object.assign(new Error("Network Error"), { code: "ERR_NETWORK" }));
    expect(e.kind).toBe("network");
    expect(e.message).toMatch(/Can't reach the server/);
  });

  it("an abort is cancelled and says nothing", () => {
    expect(classifyCrmError(Object.assign(new Error("canceled"), { name: "CanceledError" }))).toMatchObject({ kind: "cancelled", message: "" });
    expect(classifyCrmError({ name: "AbortError" }).kind).toBe("cancelled");
  });

  it("keeps the server's own words for a validation or conflict message, and its stable code", () => {
    expect(classifyCrmError({ status: 409, message: "Reload and try again", code: "SALES_CRM_STAGE_CONFLICT" })).toMatchObject({ message: "Reload and try again", code: "SALES_CRM_STAGE_CONFLICT" });
    expect(crmErrorMessage({ status: 400, message: "Phone number must contain 7 to 15 digits" })).toBe("Phone number must contain 7 to 15 digits");
  });

  it("never shows a hidden record's existence: any 404 reads the same", () => {
    expect(classifyCrmError({ status: 404, message: "Lead not found" }).message).toBe(classifyCrmError({ status: 404, message: "Something else" }).message);
  });

  it("falls back to a friendly message when the server sends none or a transport default", () => {
    expect(classifyCrmError({ status: 400, message: "Request failed with status code 400" }).message).toBe("The request was not accepted.");
    expect(classifyCrmError({ status: 403 }).message).toBe("You do not have access to do this.");
  });

  it("copes with anything thrown", () => {
    expect(classifyCrmError(undefined).kind).toBe("network");
    expect(classifyCrmError("boom").kind).toBe("network");
  });

  it("ignores a code that is not a Sales CRM code", () => {
    expect(classifyCrmError({ status: 400, message: "x", code: "P2002" }).code).toBeNull();
  });
});
