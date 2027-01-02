import { useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import { EventData, EventCategory, EventUserPick } from "../../types";
import { apiService } from "../../services/api";
import { isAbortError } from "../../lib/apiError";
import { useAuth } from "../../contexts/AuthContext";
import { formatNominee } from "./utils";
import { buttonVariants } from "../ui/Button";
import { Notification } from "../ui/Notification";
import { cn } from "../../lib/utils";

const MyPicksPage = () => {
  const { slug } = useParams<{ slug: string }>();
  const { token } = useAuth();
  const [event, setEvent] = useState<EventData | null>(null);
  const [picks, setPicks] = useState<EventUserPick[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug || !token) return;

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    async function fetchData(eventSlug: string, authToken: string) {
      try {
        const [eventRes, picksRes] = await Promise.all([
          apiService.getEventBySlug(eventSlug, controller.signal),
          apiService.getMyEventPicks(eventSlug, authToken, controller.signal),
        ]);

        if (eventRes.data) setEvent(eventRes.data);
        else setError("Event not found");

        if (picksRes.data) setPicks(picksRes.data);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(err instanceof Error ? err.message : "Failed to load data");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchData(slug, token);
    return () => controller.abort();
  }, [slug, token]);

  const getPickForCategory = (categoryId: string): string | null => {
    const pick = picks.find((p) => p.categoryId === categoryId);
    return pick ? pick.nomineeId : null;
  };

  const handlePickChange = async (categoryId: string, nomineeId: string) => {
    try {
      setSaving(categoryId);
      setPickError(null);
      await apiService.submitEventPick(categoryId, nomineeId, token ?? "");

      // Update local state
      setPicks((prev) => {
        const existing = prev.find((p) => p.categoryId === categoryId);
        if (existing) {
          return prev.map((p) =>
            p.categoryId === categoryId ? { ...p, nomineeId } : p
          );
        }
        return [
          ...prev,
          { id: "", categoryId, userId: "", nomineeId },
        ];
      });
    } catch {
      setPickError("Failed to save pick. Please try again.");
    } finally {
      setSaving(null);
    }
  };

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

  const totalCategories = categories.length;
  const pickedCount = categories.filter(
    (cat) => getPickForCategory(cat.id) !== null
  ).length;

  return (
    <div className="max-w-3xl mx-auto px-2 sm:px-4">
      <Link
        to={`/events/${slug}`}
        className={cn(
          buttonVariants({ variant: "ghost" }),
          "p-0 type-body-sm mb-4 inline-block",
        )}
      >
        &larr; Back to event
      </Link>

      <div className="mb-8 text-center">
        <p className="type-award-eyebrow text-letterboxd-pro mb-3">
          My Picks
        </p>
        <h1
          className="type-award-title text-letterboxd-text-primary"
        >
          {event.awardShowName}
        </h1>
        <p className="type-award-figure-sm text-letterboxd-pro mt-1">
          {event.year}
        </p>
        <p className="type-body-sm text-letterboxd-text-muted mt-3">
          {pickedCount} / {totalCategories} categories picked
        </p>
      </div>

      {pickError && (
        <div className="mb-4">
          <Notification status={{ type: "error", message: pickError }} />
        </div>
      )}

      <div className="space-y-4">
        {categories.map((cat) => (
          <CategoryPickCard
            key={cat.id}
            category={cat}
            selectedNomineeId={getPickForCategory(cat.id)}
            isSaving={saving === cat.id}
            onPick={(nomineeId) => handlePickChange(cat.id, nomineeId)}
          />
        ))}
      </div>
    </div>
  );
};

interface CategoryPickCardProps {
  category: EventCategory;
  selectedNomineeId: string | null;
  isSaving: boolean;
  onPick: (nomineeId: string) => void;
}

const CategoryPickCard = ({
  category,
  selectedNomineeId,
  isSaving,
  onPick,
}: CategoryPickCardProps) => {

  return (
    <div className="bg-letterboxd-bg-secondary rounded-lg border border-letterboxd-border/50 overflow-hidden">
      <div className="px-4 py-3 border-b border-letterboxd-border/30">
        <h3 className="type-award-label text-letterboxd-pro">
          {category.name}
        </h3>
      </div>
      <div className="p-2">
        {category.nominees.map((nominee) => {
          const isSelected = selectedNomineeId === nominee.id;
          const { primary, secondary } = formatNominee(nominee, category.displayMode);

          return (
            <button
              key={nominee.id}
              onClick={() => onPick(nominee.id)}
              disabled={isSaving}
              className={`w-full text-left pad-control rounded-lg mb-1 last:mb-0 transition-colors ${
                isSelected
                  ? "bg-letterboxd-pro/15 ring-1 ring-letterboxd-pro"
                  : "hover:bg-letterboxd-bg-tertiary"
              } ${isSaving ? "opacity-50" : ""}`}
            >
              <p
                className="type-award-cell text-letterboxd-text-primary"
              >
                {primary}
                {nominee.isWinner && (
                  <span className="ml-2 text-letterboxd-pro type-caption">
                    Winner
                  </span>
                )}
              </p>
              {secondary && (
                <p className="type-caption text-letterboxd-text-muted mt-0.5">
                  {secondary}
                </p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default MyPicksPage;
