import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("App", () => {
  it("renders the Chronos shell", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: /каркас готов/i })).toBeInTheDocument();
    expect(screen.getByText(/local-first notes/i)).toBeInTheDocument();
    expect(screen.getByText(/вечер 1 \/ 50/i)).toBeInTheDocument();
  });

  it("falls back to browser mode when Tauri is unavailable", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /проверить ядро/i }));

    expect(await screen.findByText(/режим браузера/i)).toBeInTheDocument();
  });
});
