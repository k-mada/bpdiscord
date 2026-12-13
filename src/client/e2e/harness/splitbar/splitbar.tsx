import { createRoot } from "react-dom/client";
import SplitBar from "../../../components/MflNew/SplitBar";
import "../../../index.css";

// The bar sits in the first row of a clipping scroll box, as on the standings page.
const Harness = () => (
  <main style={{ padding: 24 }}>
    <button type="button" data-testid="before">
      before
    </button>
    <div className="overflow-x-auto max-h-[50vh]" data-testid="scroller">
      <table>
        <tbody>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <tr key={i}>
              <td data-testid={`row-${i}`}>
                <SplitBar boxOffice={40 + i} awards={60} scale={200} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </main>
);

createRoot(document.getElementById("root")!).render(<Harness />);
