import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { EventData, EventCategory } from "../../types";
import { apiService } from "../../services/api";
import { isAbortError } from "../../lib/apiError";
import NomineesModal from "./NomineesModal";
import DesktopTable from "./DesktopTable";
import MobileTable from "./MobileTable";
import { getOrdinalSuffix } from "./utils";

const EventPage = () => {
  const { slug } = useParams<{ slug: string }>();
  const [event, setEvent] = useState<EventData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalCategory, setModalCategory] = useState<EventCategory | null>(
    null
  );
  const isDesktop = useMediaQuery("(min-width: 768px)");

  useEffect(() => {
    if (!slug) return;

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    async function fetchEvent(eventSlug: string) {
      try {
        const response = await apiService.getEventBySlug(
          eventSlug,
          controller.signal,
        );
        if (response.data) {
          setEvent(response.data);
        } else {
          setError("Event not found");
        }
      } catch (err) {
        if (isAbortError(err)) return;
        setError(err instanceof Error ? err.message : "Failed to load event");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchEvent(slug);
    return () => controller.abort();
  }, [slug]);

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[200px]">
        <div className="text-letterboxd-text-muted">Loading...</div>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="flex justify-center items-center min-h-[200px]">
        <div role="status" className="text-letterboxd-error">
          {error || "Event not found"}
        </div>
      </div>
    );
  }

  const categories = event.categories;

  return (
    <div className="max-w-4xl mx-auto px-2 sm:px-4">
      <div className="mb-8 sm:mb-10 text-center">
        <p className="type-award-eyebrow text-letterboxd-pro mb-3">
          Awards Event
        </p>
        <h1
          className="type-award-title text-letterboxd-text-primary"
        >
          {event.editionNumber
            ? `The ${event.editionNumber}${getOrdinalSuffix(event.editionNumber)} ${event.awardShowName}`
            : event.awardShowName}
        </h1>
        <p className="type-award-figure text-letterboxd-pro mt-1">
          {event.year}
        </p>
      </div>

      {isDesktop ? (
        <DesktopTable categories={categories} onCategoryTap={setModalCategory} />
      ) : (
        <MobileTable
          categories={categories}
          onCategoryTap={setModalCategory}
        />
      )}

      {modalCategory && (
        <NomineesModal
          category={modalCategory}
          onClose={() => setModalCategory(null)}
        />
      )}
    </div>
  );
};

export default EventPage;
