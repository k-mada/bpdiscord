import { createRoot } from "react-dom/client";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import "../../../index.css";

// items-start, not the default stretch, so each control keeps its own height.
const Harness = () => (
  <div className="flex items-start gap-3">
    <div className="select-wrapper">
      <select aria-label="Year" className="input-field">
        <option>2026</option>
      </select>
    </div>
    <input aria-label="Field" className="input-field" />
    <Input aria-label="Input" />
    <Button>Primary</Button>
    <Button variant="secondary">Secondary</Button>
    <Button variant="destructive">Destructive</Button>
    <Button variant="ghost">Ghost</Button>
    <Button size="icon" aria-label="Icon">
      ✕
    </Button>
  </div>
);

createRoot(document.getElementById("root")!).render(<Harness />);
