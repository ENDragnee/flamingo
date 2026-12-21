import { santim } from "@waldo/shared";
import { renderWithProviders } from "@waldo/testing/render";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Badge } from "./badge";
import { Button } from "./button";
import { Money } from "./money";
import { PasswordInput } from "./password-input";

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

describe("PasswordInput", () => {
  it("hides the password until the eye button shows it, and hides it again", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <label htmlFor="pw">Password</label>
        <PasswordInput id="pw" defaultValue="secret" />
      </>,
    );
    const field = screen.getByLabelText("Password");
    expect(field).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(field).toHaveAttribute("type", "text");
    expect(field).toHaveValue("secret");
    // The label names the next action; no aria-pressed to contradict it.
    expect(screen.getByRole("button", { name: "Hide password" })).not.toHaveAttribute(
      "aria-pressed",
    );

    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(field).toHaveAttribute("type", "password");
  });

  it("never submits the form it sits in", async () => {
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    renderWithProviders(
      <form onSubmit={(event) => onSubmit(event.nativeEvent)}>
        <PasswordInput aria-label="Password" />
      </form>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
