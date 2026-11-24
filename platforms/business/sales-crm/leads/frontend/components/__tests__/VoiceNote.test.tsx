import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { VoiceNotePlayer, VoiceNoteRecorder } from "../VoiceNote";
import { followupsApi, serverError } from "../../__tests__/test-utils";

const mockApi = followupsApi();
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmFollowupsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
}));

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static payload = new Blob(["audio-bytes"], { type: "audio/webm" });
  static supported = true;
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public stream: any) { FakeRecorder.instances.push(this); }
  static isTypeSupported() { return true; }
  start() { this.state = "recording"; }
  stop() { this.state = "inactive"; this.ondataavailable?.({ data: FakeRecorder.payload }); this.onstop?.(); }
}

const track = { stop: jest.fn() };
const getUserMedia = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  FakeRecorder.instances = [];
  FakeRecorder.payload = new Blob(["audio-bytes"], { type: "audio/webm" });
  getUserMedia.mockResolvedValue({ getTracks: () => [track] });
  (global as any).MediaRecorder = FakeRecorder;
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  URL.createObjectURL = jest.fn(() => "blob:preview");
  URL.revokeObjectURL = jest.fn();
});
afterEach(() => { jest.useRealTimers(); });

const startRecording = async () => {
  fireEvent.click(screen.getByRole("button", { name: /Record voice note/i }));
  await act(async () => { await Promise.resolve(); });
};

describe("VoiceNoteRecorder", () => {
  it("explains when the browser cannot record", async () => {
    delete (global as any).MediaRecorder;
    render(<VoiceNoteRecorder onChange={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Record voice note/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not supported in this browser");
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("shows a clear error when microphone permission is denied and releases nothing it never got", async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    render(<VoiceNoteRecorder onChange={jest.fn()} />);
    await startRecording();
    expect(screen.getByRole("alert")).toHaveTextContent("Microphone permission was not granted");
    expect(screen.getByRole("button", { name: /Record voice note/i })).toBeInTheDocument();
  });

  it("records, counts time, stops, previews and reports the result", async () => {
    const onChange = jest.fn();
    render(<VoiceNoteRecorder onChange={onChange} />);
    await startRecording();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    const stopButton = screen.getByRole("button", { name: /Stop recording/i });
    expect(stopButton).toHaveFocus();
    act(() => { jest.advanceTimersByTime(3000); });
    expect(screen.getByTestId("voice-timer")).toHaveTextContent("0:03 / 5:00");
    fireEvent.click(stopButton);
    expect(track.stop).toHaveBeenCalled();
    expect(screen.getByLabelText("Voice note preview")).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ durationSeconds: 3, blob: expect.any(Blob) }));
    expect(screen.getByRole("status")).toHaveTextContent("Recording ready");
  });

  it("stops by itself at the 5-minute limit", async () => {
    const onChange = jest.fn();
    render(<VoiceNoteRecorder onChange={onChange} />);
    await startRecording();
    act(() => { jest.advanceTimersByTime(300_500); });
    expect(FakeRecorder.instances[0].state).toBe("inactive");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ durationSeconds: 300 }));
    expect(screen.getByRole("status")).toHaveTextContent(/Recording ready, 5:00/);
  });

  it("rejects an empty recording", async () => {
    FakeRecorder.payload = new Blob([], { type: "audio/webm" });
    const onChange = jest.fn();
    render(<VoiceNoteRecorder onChange={onChange} />);
    await startRecording();
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));
    expect(screen.getByRole("alert")).toHaveTextContent("No audio was captured");
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ blob: expect.anything() }));
  });

  it("rejects a recording larger than 5 MB", async () => {
    FakeRecorder.payload = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "audio/webm" });
    const onChange = jest.fn();
    render(<VoiceNoteRecorder onChange={onChange} />);
    await startRecording();
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));
    expect(screen.getByRole("alert")).toHaveTextContent("larger than 5 MB");
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("discard clears the preview; re-record starts a fresh recording", async () => {
    const onChange = jest.fn();
    render(<VoiceNoteRecorder onChange={onChange} />);
    await startRecording();
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));
    fireEvent.click(screen.getByRole("button", { name: /Discard recording/i }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
    expect(screen.getByRole("button", { name: /Record voice note/i })).toBeInTheDocument();

    await startRecording();
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));
    fireEvent.click(screen.getByRole("button", { name: /Re-record/i }));
    await act(async () => { await Promise.resolve(); });
    expect(FakeRecorder.instances).toHaveLength(3);
    expect(screen.getByRole("button", { name: /Stop recording/i })).toBeInTheDocument();
  });

  it("releases the microphone when it is unmounted mid-recording", async () => {
    const { unmount } = render(<VoiceNoteRecorder onChange={jest.fn()} />);
    await startRecording();
    unmount();
    expect(track.stop).toHaveBeenCalled();
  });
});

describe("VoiceNotePlayer", () => {
  const props = { leadId: "l1", followupId: "f1", durationSeconds: 14, onRemoved: jest.fn(), onReplaced: jest.fn() };

  it("fetches the audio through the authenticated API only when asked, then plays it", async () => {
    jest.useRealTimers();
    render(<VoiceNotePlayer {...props} canRemove={false} />);
    expect(mockApi.downloadVoiceNote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Play voice note" }));
    expect(await screen.findByLabelText("Follow-up voice note")).toHaveAttribute("src", "blob:preview");
    expect(mockApi.downloadVoiceNote).toHaveBeenCalledWith("l1", "f1");
  });

  it("shows the server's refusal when playback is denied", async () => {
    jest.useRealTimers();
    mockApi.downloadVoiceNote.mockRejectedValueOnce(serverError(403, "You cannot play this voice note."));
    render(<VoiceNotePlayer {...props} canRemove={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Play voice note" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("hides Replace and Remove without entitlement", () => {
    render(<VoiceNotePlayer {...props} canRemove={false} />);
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
  });

  it("asks for confirmation before removing, and Cancel keeps the note", async () => {
    jest.useRealTimers();
    render(<VoiceNotePlayer {...props} canRemove />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(mockApi.removeVoiceNote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
    await waitFor(() => expect(mockApi.removeVoiceNote).toHaveBeenCalledWith("l1", "f1"));
    await waitFor(() => expect(props.onRemoved).toHaveBeenCalled());
  });

  it("reports a failed removal without claiming success", async () => {
    jest.useRealTimers();
    mockApi.removeVoiceNote.mockRejectedValueOnce(serverError(500, "boom"));
    const onRemoved = jest.fn();
    render(<VoiceNotePlayer {...props} onRemoved={onRemoved} canRemove />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
    expect(await screen.findByRole("alert", {}, { timeout: 2000 })).toBeInTheDocument();
    expect(onRemoved).not.toHaveBeenCalled();
  });
});

describe("VoiceNotePlayer replace and add", () => {
  const props = { leadId: "l1", followupId: "f1", durationSeconds: 14, onRemoved: jest.fn(), onReplaced: jest.fn() };
  const record = async (seconds = 2) => {
    fireEvent.click(screen.getByRole("button", { name: /Record voice note/i }));
    await act(async () => { await Promise.resolve(); });
    act(() => { jest.advanceTimersByTime(seconds * 1000); });
    fireEvent.click(screen.getByRole("button", { name: /Stop recording/i }));
  };

  it("replaces: record, save replacement uploads to the same follow-up and reports it", async () => {
    render(<VoiceNotePlayer {...props} canRemove />);
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(screen.getByRole("button", { name: "Save replacement" })).toBeDisabled();
    await record(2);
    jest.useRealTimers();
    fireEvent.click(screen.getByRole("button", { name: "Save replacement" }));
    await waitFor(() => expect(mockApi.uploadVoiceNote).toHaveBeenCalledWith("l1", "f1", expect.any(File), 2));
    await waitFor(() => expect(props.onReplaced).toHaveBeenCalled());
  });

  it("a failed replacement says the previous recording is unchanged", async () => {
    mockApi.uploadVoiceNote.mockRejectedValueOnce(serverError(500, "storage down"));
    const onReplaced = jest.fn();
    render(<VoiceNotePlayer {...props} onReplaced={onReplaced} canRemove />);
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    await record(1);
    jest.useRealTimers();
    fireEvent.click(screen.getByRole("button", { name: "Save replacement" }));
    expect(await screen.findByText(/previous recording is unchanged/i, {}, { timeout: 2000 })).toBeInTheDocument();
    expect(onReplaced).not.toHaveBeenCalled();
  });

  it("offers Add voice note on a follow-up without one and no player or Remove", async () => {
    render(<VoiceNotePlayer {...props} hasNote={false} durationSeconds={null} canRemove />);
    expect(screen.queryByRole("button", { name: "Play voice note" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add voice note" }));
    expect(screen.getByRole("button", { name: "Save voice note" })).toBeDisabled();
  });

  it("renders nothing actionable for a viewer without entitlement and no note", () => {
    render(<VoiceNotePlayer {...props} hasNote={false} canRemove={false} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("VoiceNoteRecorder accessibility", () => {
  it("moves focus to the error when permission is denied and points the group at its hint", async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    render(<VoiceNoteRecorder onChange={jest.fn()} />);
    expect(screen.getByRole("group", { name: "Voice note" })).toHaveAccessibleDescription(/microphone permission/i);
    await startRecording();
    expect(screen.getByRole("alert")).toHaveFocus();
  });
});
