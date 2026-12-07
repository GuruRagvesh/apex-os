import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ImportWorkflowDialog from "../ImportWorkflowDialog";

let mockActions: string[] = ["database.import"];
jest.mock("@apex/sales-crm-shared/api", () => ({
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));

const batch = (over: Record<string, unknown> = {}) => ({ id: "b1", collection: "clients", source: "MASTER_CSV", dryRun: true, fileName: "clients.csv", rowsTotal: 3, rowsSucceeded: 2, rowsFailed: 1, status: "VALIDATED", errors: [], createdAt: "2026-11-16T00:00:00Z", rows: [
  { rowNumber: 2, status: "SKIPPED", message: null }, { rowNumber: 3, status: "SKIPPED", message: null }, { rowNumber: 4, status: "DUPLICATE", message: "A record with these unique details already exists" },
], ...over });

function Harness({ run, loadHistory, contextKey = "clients", onApplied = jest.fn() }: { run: jest.Mock; loadHistory?: jest.Mock; contextKey?: string; onApplied?: jest.Mock }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open import</button>
      {open && <ImportWorkflowDialog id="t-import" title="Import clients" requiredAction="database.import" accept=".csv" fileHint="CSV file" contextKey={contextKey} run={run} loadHistory={loadHistory ?? jest.fn().mockResolvedValue({ items: [] })} onApplied={onApplied} onClose={() => setOpen(false)} />}
    </>
  );
}
const file = () => new File(["company_name\nAcme"], "clients.csv", { type: "text/csv" });
async function openAndChoose(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Open import" }));
  await user.upload(screen.getByLabelText("CSV file"), file());
}

beforeEach(() => { mockActions = ["database.import"]; });

describe("ImportWorkflowDialog (shared Lead and master-data import)", () => {
  it("validates first, shows the preview and the rows that need attention, and only imports after confirmation", async () => {
    const user = userEvent.setup();
    const run = jest.fn().mockResolvedValueOnce(batch()).mockResolvedValueOnce(batch({ dryRun: false, status: "PARTIAL", rowsSucceeded: 2, rows: [{ rowNumber: 2, status: "CREATED", message: null }, { rowNumber: 3, status: "CREATED", message: null }, { rowNumber: 4, status: "DUPLICATE", message: "A record with these unique details already exists" }] }));
    const onApplied = jest.fn();
    render(<Harness run={run} onApplied={onApplied} />);
    await openAndChoose(user);
    expect(screen.getByRole("button", { name: "Validate file" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Validate file" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenLastCalledWith(expect.any(File), true);
    expect(await screen.findByText(/2 of 3 rows are ready to import/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing has been saved yet/)).toBeInTheDocument();
    const table = screen.getByRole("region", { name: "Rows that need attention" });
    expect(within(table).getByText("4")).toBeInTheDocument();
    expect(within(table).getByText("Duplicate")).toBeInTheDocument();
    expect(within(table).getByText(/unique details already exists/)).toBeInTheDocument();
    expect(onApplied).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Import 2 rows" }));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenLastCalledWith(expect.any(File), false);
    expect(await screen.findByText("Import partly completed")).toBeInTheDocument();
    expect(screen.getByText(/2 of 3 rows were imported, 1 need attention/)).toBeInTheDocument();
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Import a corrected file" })).toBeInTheDocument();
  });

  it("offers a corrected-file retry that returns to the start without keeping the previous file or result", async () => {
    const user = userEvent.setup();
    const run = jest.fn().mockResolvedValue(batch());
    render(<Harness run={run} />);
    await openAndChoose(user);
    await user.click(screen.getByRole("button", { name: "Validate file" }));
    await screen.findByText(/ready to import/);
    await user.click(screen.getByRole("button", { name: "Choose a different file" }));
    expect(screen.queryByText(/ready to import/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Validate file" })).toBeDisabled();
    expect((screen.getByLabelText("CSV file") as HTMLInputElement).files).toHaveLength(0);
  });

  it("shows a server refusal and never reaches the apply step", async () => {
    const user = userEvent.setup();
    const run = jest.fn().mockRejectedValue({ response: { data: { message: ["Unsupported import headers: password"] } } });
    render(<Harness run={run} />);
    await openAndChoose(user);
    await user.click(screen.getByRole("button", { name: "Validate file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unsupported import headers: password");
    expect(screen.queryByRole("button", { name: /^Import \d+ row/ })).not.toBeInTheDocument();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("cannot import when no row is acceptable", async () => {
    const user = userEvent.setup();
    const run = jest.fn().mockResolvedValue(batch({ rowsSucceeded: 0, rowsFailed: 3, rows: [{ rowNumber: 2, status: "FAILED", message: "company_name is required" }] }));
    render(<Harness run={run} />);
    await openAndChoose(user);
    await user.click(screen.getByRole("button", { name: "Validate file" }));
    expect(await screen.findByRole("button", { name: "Import 0 rows" })).toBeDisabled();
  });

  it("locks the dialog while the server works: Escape and the buttons do nothing", async () => {
    const user = userEvent.setup();
    let release: (value: unknown) => void = () => undefined;
    const run = jest.fn().mockReturnValue(new Promise((resolve) => { release = resolve; }));
    render(<Harness run={run} />);
    await openAndChoose(user);
    await user.click(screen.getByRole("button", { name: "Validate file" }));
    expect(screen.getByRole("status")).toHaveTextContent("Checking every row on the server");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    release(batch());
    expect(await screen.findByText(/ready to import/)).toBeInTheDocument();
  });

  it("discards a validation made for another dataset", async () => {
    const user = userEvent.setup();
    const run = jest.fn().mockResolvedValue(batch());
    const { rerender } = render(<Harness run={run} contextKey="clients" />);
    await openAndChoose(user);
    await user.click(screen.getByRole("button", { name: "Validate file" }));
    await screen.findByText(/ready to import/);
    rerender(<Harness run={run} contextKey="vendors" />);
    expect(screen.queryByText(/ready to import/)).not.toBeInTheDocument();
  });

  it("closes itself when the Sales CRM function is revoked while it is open", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness run={jest.fn()} />);
    await user.click(screen.getByRole("button", { name: "Open import" }));
    expect(screen.getByRole("dialog", { name: "Import clients" })).toBeInTheDocument();
    mockActions = [];
    rerender(<Harness run={jest.fn()} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps focus inside, stays open on Escape, closes with × and returns focus to the opener", async () => {
    const user = userEvent.setup();
    render(<Harness run={jest.fn()} />);
    const opener = screen.getByRole("button", { name: "Open import" });
    await user.click(opener);
    expect(screen.getByLabelText("CSV file")).toHaveFocus();
    // A form dialog keeps what was typed: Escape does nothing, only × or Cancel close it.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("lists the person's recent imports and says so when history cannot be loaded", async () => {
    const user = userEvent.setup();
    const loadHistory = jest.fn().mockResolvedValue({ items: [batch({ status: "COMPLETED", dryRun: false, rowsSucceeded: 3, fileName: "a-very-long-file-name-that-must-wrap-safely-without-widening-the-dialog-at-375px-wide.csv" })] });
    const { unmount } = render(<Harness run={jest.fn()} loadHistory={loadHistory} />);
    await user.click(screen.getByRole("button", { name: "Open import" }));
    expect(await screen.findByText(/a-very-long-file-name/)).toBeInTheDocument();
    expect(screen.getByText(/import, Import completed \(3\/3 rows\)/)).toBeInTheDocument();
    unmount();
    render(<Harness run={jest.fn()} loadHistory={jest.fn().mockRejectedValue(new Error("down"))} />);
    await user.click(screen.getByRole("button", { name: "Open import" }));
    expect(await screen.findByText("Import history could not be loaded.")).toBeInTheDocument();
  });

  it("caps a very long problem list and says how many are not shown", async () => {
    const user = userEvent.setup();
    const rows = Array.from({ length: 600 }, (_v, i) => ({ rowNumber: i + 2, status: "FAILED", message: `Row problem ${i}` }));
    const run = jest.fn().mockResolvedValue(batch({ rowsTotal: 600, rowsSucceeded: 0, rowsFailed: 600, rows }));
    render(<Harness run={run} />);
    await openAndChoose(user);
    await user.click(screen.getByRole("button", { name: "Validate file" }));
    expect(await screen.findByText("Showing the first 500 of 600 rows that need attention.")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Rows that need attention" })).getAllByRole("row")).toHaveLength(501);
  });

  it('moves focus to each new step instead of dropping it to the page', async () => {
    const user = userEvent.setup();
    const run = jest.fn().mockResolvedValue(batch());
    render(<Harness run={run} />);
    await openAndChoose(user);
    await user.click(screen.getByRole('button', { name: 'Validate file' }));
    const headline = await screen.findByText('Validation finished');
    await waitFor(() => expect(headline.closest('[role=status]')).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Choose a different file' }));
    await waitFor(() => expect(screen.getByLabelText('CSV file')).toHaveFocus());
  });
});
