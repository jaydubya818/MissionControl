import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OperatorControlsModal } from "./OperatorControlsModal";

const setMode = vi.hoisted(() => vi.fn(async () => ({ success: true })));

vi.mock("../../../convex/_generated/api", () => ({
  api: {
    operatorControls: {
      getCurrent: "operatorControls.getCurrent",
      listHistory: "operatorControls.listHistory",
      setMode: "operatorControls.setMode",
    },
  },
}));

vi.mock("convex/react", () => ({
  useQuery: () => undefined,
  useMutation: () => setMode,
}));

describe("OperatorControlsModal", () => {
  beforeEach(() => setMode.mockClear());

  it("does not offer an unscoped (all-workspace) mode change when no workspace is selected", () => {
    render(<OperatorControlsModal projectId={null} onClose={vi.fn()} />);

    const apply = screen.getByRole("button", { name: "Apply Mode" });
    expect(apply).toBeDisabled();
    expect(screen.getByText("Select a workspace to change its operator controls.")).toBeInTheDocument();
    fireEvent.click(apply);
    expect(setMode).not.toHaveBeenCalled();
  });

  it("applies the mode to the selected workspace", async () => {
    const onClose = vi.fn();
    render(<OperatorControlsModal projectId={"project-1" as never} onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", { name: "Apply Mode" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(setMode).toHaveBeenCalledWith(expect.objectContaining({ projectId: "project-1", mode: "NORMAL" }));
  });
});
