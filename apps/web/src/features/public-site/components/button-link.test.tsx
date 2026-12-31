import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ButtonLink } from "./button-link.client";

it("keeps the outline's border", () => {
  render(
    <ButtonLink href="/sign-in" variant="outline">
      Staff sign-in
    </ButtonLink>,
  );
  const link = screen.getByRole("link", { name: "Staff sign-in" });
  expect(link).toHaveClass("border-border");
  expect(link).not.toHaveClass("border-transparent");
});
