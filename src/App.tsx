import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  comparePeopleBySurnameThenFirstName,
  displayFactTag,
  matchesPersonSearch,
  parseGedcom,
  type Family,
  type GedcomData,
  type Person,
  type SourceCitation,
} from "./gedcom";
import { supabase } from "./supabase";

const selectedPersonStorageKey = "kinship:last-selected-person";

function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value);
}

function personLabel(person: Person | undefined, id: string): string {
  return person?.name ?? `Unknown person (${id})`;
}

function factSummary(fact: {
  value: string;
  date?: string;
  place?: string;
}): string {
  return [fact.date, fact.place, fact.value].filter(Boolean).join(" · ");
}

function SourceLinks({ sources }: { sources?: SourceCitation[] }) {
  if (!sources?.length) return null;

  const sourceNames = sources.map((source) => source.title).join("; ");
  const heading = sources.length === 1 ? "Source" : "Sources";
  const description = `${heading}: ${sourceNames}`;

  return (
    <span className="fact-sources">
      <span
        className="source-tip"
        tabIndex={0}
        role="group"
        aria-label={description}
      >
        <span className="source-indicator" aria-hidden="true">
          i
        </span>
        <span className="source-tooltip">
          <strong>{heading}</strong>
          {sources.map((source, index) => (
            <span key={`${source.title}-${index}`}>
              {source.url ? (
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title}
                </a>
              ) : (
                source.title
              )}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

function FamilyLinks({
  heading,
  family,
  ids,
  people,
  onSelect,
}: {
  heading: string;
  family: Family;
  ids: string[];
  people: Map<string, Person>;
  onSelect: (id: string) => void;
}) {
  if (ids.length === 0) return null;

  return (
    <section className="family-block">
      <h3>{heading}</h3>
      <div className="family-people">
        {ids.map((id) => (
          <button
            className="person-chip"
            key={`${family.id}-${id}`}
            onClick={() => onSelect(id)}
          >
            <span className="avatar">
              {personLabel(people.get(id), id).charAt(0)}
            </span>
            <span>
              <strong>{personLabel(people.get(id), id)}</strong>
              <small>{id}</small>
            </span>
            <span className="arrow" aria-hidden="true">
              ↗
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function App() {
  const [data, setData] = useState<GedcomData | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [passwordFormOpen, setPasswordFormOpen] = useState(false);
  const [passwordRecoveryRequired, setPasswordRecoveryRequired] =
    useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [shareStatus, setShareStatus] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [selectionStorageError, setSelectionStorageError] = useState("");
  const [fileName, setFileName] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const accessToken = session?.access_token;
  const hasArchiveAccess = Boolean(session);

  useEffect(() => {
    if (!supabase) return;

    let cancelled = false;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (cancelled) return;
      setSession(nextSession);
      setAuthError("");
      setAuthLoading(false);
      if (event === "PASSWORD_RECOVERY") {
        setPasswordFormOpen(true);
        setPasswordRecoveryRequired(true);
        setData(null);
      } else if (event === "SIGNED_OUT") {
        setPasswordFormOpen(false);
        setPasswordRecoveryRequired(false);
        setData(null);
        setSelectedId("");
        setFileName("");
      }
    });

    void supabase.auth
      .getSession()
      .then(({ data: sessionData, error: sessionError }) => {
        if (cancelled) return;
        if (sessionError)
          setAuthError("Could not check your sign-in. Please reload the page.");
        setSession(sessionData.session);
        setAuthLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setAuthError("Could not check your sign-in. Please reload the page.");
        setAuthLoading(false);
      });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!accessToken || passwordFormOpen) return;

    let cancelled = false;

    async function loadArchive() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/archive", {
          headers: accessToken
            ? { Authorization: `Bearer ${accessToken}` }
            : {},
        });
        if (response.status === 401 && supabase) {
          setData(null);
          const { error: signOutError } = await supabase.auth.signOut();
          setAuthError(
            signOutError
              ? "Your sign-in has expired. Reload the page and sign in again."
              : "Your sign-in has expired. Please sign in again.",
          );
          return;
        }
        if (!response.ok) {
          const detail = (await response.text()).trim().slice(0, 240);
          const suffix = detail ? `: ${detail}` : "";
          throw new Error(
            `Could not load the family archive (HTTP ${response.status})${suffix}.`,
          );
        }
        const parsed = parseGedcom(await response.text());
        if (parsed.people.length === 0) {
          throw new Error("The family archive contains no individual records.");
        }
        if (cancelled) return;
        const defaultId =
          parsed.people.find((person) => person.id === "I00001")?.id ??
          parsed.people[0].id;
        const linkedId = new URLSearchParams(window.location.search).get(
          "person",
        );
        let rememberedId: string | null = null;
        try {
          rememberedId = window.localStorage.getItem(selectedPersonStorageKey);
        } catch {
          setSelectionStorageError(
            "This browser could not remember your selected person.",
          );
        }
        const selectedPersonId =
          parsed.people.find((person) => person.id === linkedId)?.id ??
          parsed.people.find((person) => person.id === rememberedId)?.id ??
          defaultId;
        setData(parsed);
        selectPerson(selectedPersonId);
        setFileName("family-archive.ged");
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "The family archive could not be read.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadArchive();
    return () => {
      cancelled = true;
    };
  }, [accessToken, loadAttempt, passwordFormOpen]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;

    setAuthBusy(true);
    setAuthError("");
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: authEmail.trim(),
        password: authPassword,
      });
      if (signInError) {
        setAuthError(
          "Sign-in failed. Check your details or ask for an archive invitation.",
        );
      } else {
        setAuthPassword("");
      }
    } catch {
      setAuthError("Sign-in is temporarily unavailable. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;

    setAuthBusy(true);
    setAuthError("");
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) setAuthError("Could not sign out. Please try again.");
    } catch {
      setAuthError("Could not sign out. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function sendPasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;

    setAuthBusy(true);
    setAuthError("");
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        authEmail.trim(),
        { redirectTo: window.location.origin },
      );
      if (resetError) {
        setAuthError("Could not send a reset link. Please try again.");
      } else {
        setResetEmailSent(true);
      }
    } catch {
      setAuthError("Could not send a reset link. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    if (resetPassword.length < 8) {
      setAuthError("Choose a password with at least 8 characters.");
      return;
    }
    if (resetPassword !== confirmPassword) {
      setAuthError("The passwords do not match.");
      return;
    }

    setAuthBusy(true);
    setAuthError("");
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: resetPassword,
      });
      if (updateError) {
        setAuthError("Could not update your password. Please try again.");
      } else {
        setPasswordFormOpen(false);
        setPasswordRecoveryRequired(false);
        setResetPassword("");
        setConfirmPassword("");
      }
    } catch {
      setAuthError("Could not update your password. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  const peopleById = useMemo(
    () => new Map((data?.people ?? []).map((person) => [person.id, person])),
    [data],
  );
  const familiesById = useMemo(
    () => new Map((data?.families ?? []).map((family) => [family.id, family])),
    [data],
  );
  const person = selectedId ? peopleById.get(selectedId) : undefined;

  const results = useMemo(() => {
    if (!data) return [];
    const search = query.trim().toLocaleLowerCase();
    const sorted = [...data.people].sort(comparePeopleBySurnameThenFirstName);
    return sorted
      .filter((item) => matchesPersonSearch(item, search))
      .slice(0, 100);
  }, [data, query]);

  function showPerson(id: string) {
    if (peopleById.has(id)) {
      selectPerson(id);
      setQuery("");
    }
  }

  function selectPerson(id: string) {
    setSelectedId(id);
    setShareStatus("");
    const url = new URL(window.location.href);
    url.searchParams.set("person", id);
    window.history.replaceState(window.history.state, "", url);
    try {
      window.localStorage.setItem(selectedPersonStorageKey, id);
      setSelectionStorageError("");
    } catch {
      setSelectionStorageError(
        "This browser could not remember your selected person.",
      );
    }
  }

  async function sharePerson() {
    if (!person) return;

    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set("person", person.id);
    const shareUrl = url.toString();
    setShareStatus("");

    if (navigator.share) {
      try {
        await navigator.share({
          title: person.name,
          text: `View ${person.name} in the family archive. Sign-in is required.`,
          url: shareUrl,
        });
        setShareStatus("Share link sent.");
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareStatus("Link copied. The recipient will need archive access.");
    } catch {
      setShareStatus(
        "Could not copy the link. You can copy it from the address bar.",
      );
    }
  }

  const birth = person?.facts.find((fact) => fact.tag === "BIRT");
  const death = person?.facts.find((fact) => fact.tag === "DEAT");
  const originFamilies = (person?.familyAsChild ?? [])
    .map((id) => familiesById.get(id))
    .filter((family): family is Family => Boolean(family));
  const ownFamilies = (person?.familyAsSpouse ?? [])
    .map((id) => familiesById.get(id))
    .filter((family): family is Family => Boolean(family));

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Kinship home">
          <span className="brand-mark">k</span>
          <span>
            kinship<span className="brand-period">.</span>
          </span>
        </a>
        <div className="topbar-right">
          <span className="privacy-label">
            <span className="privacy-dot" />
            {session
              ? `Private archive · ${session.user.email ?? "Signed in"}`
              : "Invite-only archive"}
          </span>
          {session && authError && (
            <span className="auth-feedback" role="alert">
              {authError}
            </span>
          )}
          {session && !passwordFormOpen && (
            <button
              className="quiet-button"
              onClick={() => {
                setPasswordFormOpen(true);
                setData(null);
                setAuthError("");
              }}
            >
              Change password
            </button>
          )}
          {session && (
            <button
              className="quiet-button"
              disabled={authBusy}
              onClick={() => void signOut()}
            >
              {authBusy ? "Signing out…" : "Sign out"}
            </button>
          )}
        </div>
      </header>

      <section className="intro">
        <p className="eyebrow">YOUR FAMILY, REMEMBERED</p>
        <h1>
          A living archive
          <br />
          of the people before us.
        </h1>
        <p className="intro-copy">
          Explore the stories, dates, and connections held in your family
          history.
        </p>
      </section>

      {!data || passwordFormOpen ? (
        <section className="welcome-card">
          <div className="welcome-art" aria-hidden="true">
            <div className="tree-line tree-line-one" />
            <div className="tree-line tree-line-two" />
            <div className="tree-line tree-line-three" />
            <span className="tree-node node-one">A</span>
            <span className="tree-node node-two">J</span>
            <span className="tree-node node-three">M</span>
            <span className="tree-node node-four">E</span>
            <span className="tree-node node-five">R</span>
          </div>
          <div className="welcome-copy">
            <p className="eyebrow">
              {authLoading
                ? "CHECKING ACCESS"
                : passwordFormOpen && session
                  ? "UPDATE PASSWORD"
                  : resetMode && !hasArchiveAccess
                    ? "RESET PASSWORD"
                    : !supabase
                      ? "SIGN-IN NOT CONFIGURED"
                      : !hasArchiveAccess
                        ? "INVITE-ONLY ACCESS"
                        : loading
                          ? "OPENING ARCHIVE"
                          : "ARCHIVE UNAVAILABLE"}
            </p>
            <h2>
              {authLoading
                ? "Checking your sign-in."
                : passwordFormOpen && session
                  ? "Set a new password."
                  : resetMode && !hasArchiveAccess
                    ? "Reset your password."
                    : !supabase
                      ? "Sign-in is not configured."
                      : !hasArchiveAccess
                        ? "Sign in to your family archive."
                        : loading
                          ? "Loading your family story."
                          : "We couldn’t open the archive."}
            </h2>
            <p aria-live="polite">
              {authLoading
                ? "Please wait while we check your access."
                : passwordFormOpen && session
                  ? "Choose a new password for your archive account."
                  : resetMode && !hasArchiveAccess
                    ? "Enter your invited account email. If it matches an account, we’ll send a reset link."
                    : !supabase
                      ? "The archive administrator needs to configure Supabase Auth."
                      : !hasArchiveAccess
                        ? "Use your archive account email and password. After opening your invitation link, choose Change password to set your first password."
                        : loading
                          ? "The family archive is loading from private storage."
                          : error || "The family archive could not be read."}
            </p>
            {!authLoading && supabase && passwordFormOpen && session && (
              <>
                {authError && (
                  <p className="auth-error" role="alert">
                    {authError}
                  </p>
                )}
                <form
                  className="auth-form"
                  onSubmit={(event) => void updatePassword(event)}
                >
                  <label>
                    New password
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      required
                      value={resetPassword}
                      onChange={(event) => setResetPassword(event.target.value)}
                      disabled={authBusy}
                    />
                  </label>
                  <label>
                    Confirm new password
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      required
                      value={confirmPassword}
                      onChange={(event) =>
                        setConfirmPassword(event.target.value)
                      }
                      disabled={authBusy}
                    />
                  </label>
                  <div className="auth-actions">
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={authBusy}
                    >
                      {authBusy ? "Updating…" : "Update password"}
                    </button>
                    {!passwordRecoveryRequired && (
                      <button
                        className="auth-link"
                        type="button"
                        onClick={() => setPasswordFormOpen(false)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              </>
            )}
            {!authLoading && supabase && !hasArchiveAccess && resetMode && (
              <>
                {authError && (
                  <p className="auth-error" role="alert">
                    {authError}
                  </p>
                )}
                {resetEmailSent && (
                  <p className="auth-success" role="status">
                    If an invited account matches that email, a password reset
                    link has been sent.
                  </p>
                )}
                <form
                  className="auth-form"
                  onSubmit={(event) => void sendPasswordReset(event)}
                >
                  <label>
                    Email
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(event) => {
                        setAuthEmail(event.target.value);
                        setResetEmailSent(false);
                      }}
                      disabled={authBusy}
                    />
                  </label>
                  <div className="auth-actions">
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={authBusy}
                    >
                      {authBusy ? "Sending…" : "Send reset link"}
                    </button>
                    <button
                      className="auth-link"
                      type="button"
                      onClick={() => {
                        setResetMode(false);
                        setAuthError("");
                      }}
                    >
                      Back to sign in
                    </button>
                  </div>
                </form>
              </>
            )}
            {!authLoading && supabase && !hasArchiveAccess && !resetMode && (
              <>
                {authError && (
                  <p className="auth-error" role="alert">
                    {authError}
                  </p>
                )}
                <form
                  className="auth-form"
                  onSubmit={(event) => void signIn(event)}
                >
                  <label>
                    Email
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(event) => setAuthEmail(event.target.value)}
                      disabled={authBusy}
                    />
                  </label>
                  <label>
                    Password
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      value={authPassword}
                      onChange={(event) => setAuthPassword(event.target.value)}
                      disabled={authBusy}
                    />
                  </label>
                  <button
                    className="primary-button"
                    type="submit"
                    disabled={authBusy}
                  >
                    {authBusy ? "Signing in…" : "Sign in"}
                  </button>
                </form>
                <button
                  className="auth-link reset-link"
                  type="button"
                  onClick={() => {
                    setResetMode(true);
                    setResetEmailSent(false);
                    setAuthError("");
                  }}
                >
                  Forgot your password?
                </button>
              </>
            )}
            {hasArchiveAccess && !loading && (
              <button
                className="primary-button"
                onClick={() => setLoadAttempt((attempt) => attempt + 1)}
              >
                Retry loading the archive <span aria-hidden="true">↻</span>
              </button>
            )}
          </div>
        </section>
      ) : (
        <section className="workspace">
          <aside className="directory">
            <div className="archive-heading">
              <div>
                <p className="eyebrow">FAMILY ARCHIVE</p>
                <h2>People</h2>
              </div>
              <span className="count-pill">
                {formatNumber(data.people.length)}
              </span>
            </div>
            <label className="search-field">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                placeholder="Search a name or ID"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query && (
                <button aria-label="Clear search" onClick={() => setQuery("")}>
                  ×
                </button>
              )}
            </label>
            <p className="list-caption">
              {query ? "Search results · up to 100" : "Surname A–Z · First 100"}
            </p>
            <div className="people-list">
              {results.map((item) => (
                <button
                  className={`person-row${item.id === selectedId ? " selected" : ""}`}
                  key={item.id}
                  onClick={() => selectPerson(item.id)}
                >
                  <span
                    className={`avatar avatar-${item.sex.toLowerCase() || "unknown"}`}
                  >
                    {item.name.charAt(0)}
                  </span>
                  <span className="person-row-text">
                    <strong>{item.name}</strong>
                    <small>{item.id}</small>
                  </span>
                  {item.id === selectedId && <span className="selected-dot" />}
                </button>
              ))}
              {results.length === 0 && (
                <p className="empty-search">
                  No people found. Try another name.
                </p>
              )}
            </div>
          </aside>

          <article className="profile">
            {person ? (
              <>
                <div className="profile-heading">
                  <div className="profile-monogram">
                    {person.name.charAt(0)}
                  </div>
                  <div className="profile-title">
                    <p className="eyebrow">PERSON RECORD · {person.id}</p>
                    <h2>{person.name}</h2>
                    <p className="life-dates">
                      {birth?.date || birth?.place
                        ? `b. ${factSummary(birth)}`
                        : "Birth details unknown"}
                      {death?.date || death?.place
                        ? `  ·  d. ${factSummary(death)}`
                        : ""}
                    </p>
                  </div>
                  <div className="profile-actions">
                    <button
                      className="quiet-button"
                      onClick={() => void sharePerson()}
                    >
                      Share
                    </button>
                    {shareStatus && (
                      <span className="share-feedback" role="status">
                        {shareStatus}
                      </span>
                    )}
                  </div>
                </div>

                <div className="profile-stats">
                  <div>
                    <small>Born</small>
                    <strong>{birth?.date ?? "Not recorded"}</strong>
                  </div>
                  <div>
                    <small>Birthplace</small>
                    <strong>{birth?.place ?? "Not recorded"}</strong>
                  </div>
                  <div>
                    <small>Sex</small>
                    <strong>{person.sex || "Not recorded"}</strong>
                  </div>
                </div>

                <section className="detail-section">
                  <div className="section-title">
                    <h3>Life events</h3>
                    <span>{person.facts.length}</span>
                  </div>
                  {person.facts.length ? (
                    <div className="event-list">
                      {person.facts.map((fact, index) => (
                        <div className="event-row" key={`${fact.tag}-${index}`}>
                          <span className="event-marker" />
                          <div>
                            <strong>
                              {displayFactTag(fact.tag, fact.type)}
                              <SourceLinks sources={fact.sources} />
                            </strong>
                            <p>
                              {factSummary(fact) ||
                                "No further details recorded"}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="muted-copy">
                      No life events recorded for this person.
                    </p>
                  )}
                </section>

                {person.sources?.length ? (
                  <section className="detail-section">
                    <div className="section-title">
                      <h3>Sources</h3>
                      <SourceLinks sources={person.sources} />
                    </div>
                  </section>
                ) : null}

                {person.notes.length > 0 && (
                  <section className="detail-section">
                    <div className="section-title">
                      <h3>Notes</h3>
                    </div>
                    {person.notes.map((note, index) => (
                      <p className="note-card" key={index}>
                        {note}
                      </p>
                    ))}
                  </section>
                )}

                {originFamilies.map((family) => (
                  <section
                    className="detail-section family-section"
                    key={family.id}
                  >
                    <div className="section-title">
                      <h3>Family of origin</h3>
                      <SourceLinks sources={family.sources} />
                      <span>{family.id}</span>
                    </div>
                    <FamilyLinks
                      heading="Parents"
                      family={family}
                      ids={family.partners}
                      people={peopleById}
                      onSelect={showPerson}
                    />
                    <FamilyLinks
                      heading="Siblings"
                      family={family}
                      ids={family.children.filter((id) => id !== person.id)}
                      people={peopleById}
                      onSelect={showPerson}
                    />
                    {family.facts
                      .filter((fact) => fact.tag !== "MARR")
                      .map((fact, index) => (
                        <p className="family-fact" key={`${fact.tag}-${index}`}>
                          {displayFactTag(fact.tag, fact.type)}
                          <SourceLinks sources={fact.sources} />
                          {factSummary(fact) ? ` · ${factSummary(fact)}` : ""}
                        </p>
                      ))}
                  </section>
                ))}

                {ownFamilies.map((family) => (
                  <section
                    className="detail-section family-section"
                    key={family.id}
                  >
                    <div className="section-title">
                      <h3>Partners &amp; children</h3>
                      <SourceLinks sources={family.sources} />
                      <span>{family.id}</span>
                    </div>
                    <FamilyLinks
                      heading="Family"
                      family={family}
                      ids={family.partners.filter((id) => id !== person.id)}
                      people={peopleById}
                      onSelect={showPerson}
                    />
                    <FamilyLinks
                      heading="Children"
                      family={family}
                      ids={family.children}
                      people={peopleById}
                      onSelect={showPerson}
                    />
                    {family.facts.map((fact, index) => (
                      <p className="family-fact" key={`${fact.tag}-${index}`}>
                        {displayFactTag(fact.tag, fact.type)}
                        <SourceLinks sources={fact.sources} />
                        {factSummary(fact) ? ` · ${factSummary(fact)}` : ""}
                      </p>
                    ))}
                  </section>
                ))}
              </>
            ) : (
              <div className="empty-profile">
                Select a person to see their record.
              </div>
            )}
          </article>
        </section>
      )}

      <footer className="page-footer">
        {data && !passwordFormOpen ? (
          <span>
            Showing <strong>{fileName}</strong> ·{" "}
            {formatNumber(data.people.length)} people ·{" "}
            {formatNumber(data.families.length)} families ·{" "}
            {formatNumber(data.sourceCount)} sources
            {data.warnings > 0 &&
              ` · ${formatNumber(data.warnings)} unreadable or duplicate lines`}
          </span>
        ) : (
          <span>
            {authLoading
              ? "Checking sign-in…"
              : !supabase
                ? "Sign-in is not configured."
                : !hasArchiveAccess
                  ? "Sign in to view the private archive."
                  : loading
                    ? "Loading archive…"
                    : "The private archive service must be available."}
          </span>
        )}
        {selectionStorageError && (
          <span className="storage-warning" role="status">
            {selectionStorageError}
          </span>
        )}
        <span className="footer-note">GEDCOM reader · Invite-only access</span>
      </footer>
    </main>
  );
}

export default App;
