import { santim } from "@waldo/shared";
import { renderWithProviders } from "@waldo/testing/render";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Badge } from "./badge";
import { Button } from "./button";
import { Money } from "./money";

describe("Button", () => {
  it("renders a native button that reports clicks", async () => {
    const onClick = vi.fn();
    renderWithProviders(<Button onClick={onClick}>Send round</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Send round" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("does not report clicks while disabled", async () => {
    const onClick = vi.fn();
    renderWithProviders(
      <Button disabled onClick={onClick}>
        Approve
      </Button>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("Money", () => {
  it("shows santim as birr", () => {
    renderWithProviders(<Money amount={santim(123450)} />);
    expect(screen.getByText("1,234.50 ETB")).toBeInTheDocument();
  });
});

describe("Badge", () => {
  it("applies the tone's colours", () => {
    renderWithProviders(<Badge tone="ready">Ready</Badge>);
    expect(screen.getByText("Ready")).toHaveClass("bg-ready-soft", "text-ready");
  });
});
