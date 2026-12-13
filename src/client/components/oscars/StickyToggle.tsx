import { OscarsViewMode } from "../../types";
import { SegmentedControl } from "../ui/SegmentedControl";
import { VIEW_MODE_TABS } from "./constants";

interface ToggleProps {
  viewMode: OscarsViewMode;
  setViewMode: (mode: OscarsViewMode) => void;
}

const StickyToggle = ({ viewMode, setViewMode }: ToggleProps) => (
  <div className="sticky top-0 z-20 bg-letterboxd-bg-primary/95 backdrop-blur-xs border-b border-letterboxd-border/30 -mx-2 sm:-mx-4 px-2 sm:px-4">
    <div className="flex justify-center py-2">
      <SegmentedControl
        label="View mode"
        options={VIEW_MODE_TABS}
        value={viewMode}
        onChange={setViewMode}
        optionClassName="px-4 sm:px-5 py-1.5 type-body-strong"
      />
    </div>
  </div>
);

export default StickyToggle;
