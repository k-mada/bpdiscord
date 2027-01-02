import { useState, useEffect } from "react";
import { EventSummary, EventData } from "../../types";
import { useAwardShows } from "../../hooks/useAwardShows";
import { apiService } from "../../services/api";
import { isAbortError } from "../../lib/apiError";
import { useAuth } from "../../contexts/AuthContext";
import CreateEventForm from "./CreateEventForm";
import EditEventView from "./EditEventView";
import { Button } from "../ui/Button";

type AdminView = "list" | "create" | "edit" | "create-award-show";

const EventAdminPage = () => {
  const {
    awardShows,
    loading: awardShowsLoading,
    error: awardShowsError,
    createAwardShow,
  } = useAwardShows();
  const [view, setView] = useState<AdminView>("list");
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<EventData | null>(null);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  // Award show form state
  const [showName, setShowName] = useState("");
  const [showSlug, setShowSlug] = useState("");
  const [showDescription, setShowDescription] = useState("");
  const [creatingShow, setCreatingShow] = useState(false);

  const { token } = useAuth();
  const getToken = () => token ?? "";

  // A reload after a create keeps the current shows; only a first load blanks the page.
  const loading =
    eventsLoading || (awardShowsLoading && awardShows.length === 0);

  const fetchEvents = async (signal?: AbortSignal) => {
    try {
      setEventsLoading(true);
      const response = await apiService.getEvents(undefined, signal);
      if (response.data) setEvents(response.data);
    } catch (err) {
      if (isAbortError(err)) return;
      setMessage("Failed to load events");
    } finally {
      if (!signal?.aborted) setEventsLoading(false);
    }
  };

  const loadEvent = async (slug: string) => {
    try {
      setEventsLoading(true);
      const response = await apiService.getEventBySlug(slug);
      if (response.data) {
        setSelectedEvent(response.data);
        setView("edit");
      }
    } catch {
      setMessage("Failed to load event");
    } finally {
      setEventsLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchEvents(controller.signal);
    return () => controller.abort();
  }, []);

  const showMessage = (msg: string) => {
    setMessage(msg);
    setTimeout(() => setMessage(null), 3000);
  };

  const handleCreateAwardShow = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setCreatingShow(true);
      const showData: { name: string; slug: string; description?: string } = {
        name: showName,
        slug: showSlug,
      };
      if (showDescription) showData.description = showDescription;
      await createAwardShow(showData, getToken());
      showMessage("Award show created");
      setShowName("");
      setShowSlug("");
      setShowDescription("");
      setView("list");
    } catch {
      showMessage("Failed to create award show");
    } finally {
      setCreatingShow(false);
    }
  };

  if (view === "create") {
    return (
      <CreateEventForm
        awardShows={awardShows}
        awardShowsError={awardShowsError}
        token={getToken()}
        onSuccess={() => {
          showMessage("Event created");
          setView("list");
          fetchEvents();
        }}
        onCancel={() => setView("list")}
      />
    );
  }

  if (view === "create-award-show") {
    return (
      <div className="max-w-2xl mx-auto px-2 sm:px-4">
        <Button
          variant="ghost"
          onClick={() => setView("list")}
          className="p-0 type-body-sm mb-4"
        >
          &larr; Back
        </Button>
        <h2
          className="type-award-heading text-letterboxd-text-primary section-gap"
        >
          Create Award Show
        </h2>
        <form onSubmit={handleCreateAwardShow} className="space-y-4">
          <div>
            <label
              htmlFor="award-show-name"
              className="block type-body-sm text-letterboxd-text-secondary mb-1"
            >
              Name
            </label>
            <input
              id="award-show-name"
              type="text"
              value={showName}
              onChange={(e) => setShowName(e.target.value)}
              className="input-field w-full"
              placeholder='e.g. The Oscars'
              required
            />
          </div>
          <div>
            <label
              htmlFor="award-show-slug"
              className="block type-body-sm text-letterboxd-text-secondary mb-1"
            >
              Slug
            </label>
            <input
              id="award-show-slug"
              type="text"
              value={showSlug}
              onChange={(e) => setShowSlug(e.target.value)}
              className="input-field w-full"
              placeholder="e.g. oscars"
              required
            />
          </div>
          <div>
            <label
              htmlFor="award-show-description"
              className="block type-body-sm text-letterboxd-text-secondary mb-1"
            >
              Description (optional)
            </label>
            <input
              id="award-show-description"
              type="text"
              value={showDescription}
              onChange={(e) => setShowDescription(e.target.value)}
              className="input-field w-full"
            />
          </div>
          <Button type="submit" loading={creatingShow} className="w-full">
            Create Award Show
          </Button>
        </form>
      </div>
    );
  }

  if (view === "edit" && selectedEvent) {
    return (
      <EditEventView
        event={selectedEvent}
        token={getToken()}
        onMessage={showMessage}
        onBack={() => {
          setView("list");
          setSelectedEvent(null);
          fetchEvents();
        }}
        onRefresh={() => loadEvent(selectedEvent.slug)}
      />
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-2 sm:px-4">
      <div className="mb-8 text-center">
        <h1
          className="type-award-title text-letterboxd-text-primary"
        >
          Event Admin
        </h1>
      </div>

      {message && (
        <div className="mb-4 p-3 bg-letterboxd-pro/20 text-letterboxd-pro type-body-sm rounded-sm">
          {message}
        </div>
      )}

      {/* Award Shows Section */}
      <div className="mb-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="type-award-label text-letterboxd-text-secondary">
            Award Shows
          </h2>
          <Button
            variant="secondary"
            onClick={() => setView("create-award-show")}
            className="type-body-sm"
          >
            New Award Show
          </Button>
        </div>
        {loading ? (
          <p className="text-letterboxd-text-muted type-body-sm">Loading...</p>
        ) : awardShows.length === 0 ? (
          <p className="text-letterboxd-text-muted type-body-sm">No award shows yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {awardShows.map((show) => (
              <span
                key={show.id}
                className="px-3 py-1 bg-letterboxd-bg-secondary text-letterboxd-text-primary type-body-sm rounded-full border border-letterboxd-border/50"
              >
                {show.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Events Section */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="type-award-label text-letterboxd-text-secondary">
          Events
        </h2>
        <Button onClick={() => setView("create")} className="type-body-sm">
          New Event
        </Button>
      </div>

      {loading ? (
        <p className="text-letterboxd-text-muted">Loading...</p>
      ) : events.length === 0 ? (
        <p className="text-letterboxd-text-muted">No events yet.</p>
      ) : (
        <div className="space-y-2">
          {events.map((event) => (
            <div
              key={event.id}
              className="flex items-center justify-between pad-card bg-letterboxd-bg-secondary rounded-lg border border-letterboxd-border/50"
            >
              <div>
                <p className="text-letterboxd-text-primary type-strong">
                  {event.awardShowName}
                </p>
                <p className="type-caption text-letterboxd-text-muted">
                  {event.year} &middot; {event.status}
                </p>
              </div>
              <Button
                variant="secondary"
                onClick={() => loadEvent(event.slug)}
                className="type-body-sm"
              >
                Manage
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default EventAdminPage;
