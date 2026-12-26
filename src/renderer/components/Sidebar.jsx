import {
  Cake,
  CalendarCheck,
  CalendarDays,
  Gauge,
  LockKeyhole,
  LogOut,
  ScrollText,
  Settings,
  Sparkles,
  UserPlus,
  HandHelping,
  Heart,
  Orbit,
  Home,
  MessageCircle,
  Phone,
  Bell,
  Package,
  ExternalLink,
  Menu,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "../responsive-shell.css";
import { Avatar } from "./ui";
import BrandMark from "./BrandMark";

const groups = [
  {
    label: "Workspace",
    items: [
      ["overview", "Overview", Home],
      ["messages", "Messages", MessageCircle],
      ["calls", "Calls", Phone],
      ["notifications", "Notifications", Bell],
      ["software-library", "Software Library", Package],
    ],
  },
  {
    label: "Community",
    items: [
      ["communities", "Communities", Orbit],
      ["guidelines", "Guidelines", ScrollText],
      ["friends", "Friends", UserPlus],
      ["introductions", "Introductions", Sparkles],
      ["birthdays", "Birthdays", Cake],
      ["help-requests", "Help Board", HandHelping],
    ],
  },
  {
    label: "Connect",
    items: [
      ["meetups", "Meetup Calendar", CalendarDays],
      ["my-meetups", "My Plans", CalendarCheck],
      ["community-calendar", "Community Calendar", CalendarDays],
    ],
  },
  {
    label: "Support",
    items: [
      ["support-requests", "Private Support", HandHelping],
      ["support", "Support Captain", Heart],
    ],
  },
];

export function MobileNavToggle({ open, setOpen }) {
  return (
    <button
      type="button"
      className="mobile-nav-toggle"
      id="mobile-nav-toggle"
      aria-label={open ? "Close navigation" : "Open navigation"}
      title={open ? "Close navigation" : "Open navigation"}
      aria-expanded={open}
      aria-controls="primary-navigation-drawer"
      onClick={() => setOpen(!open)}
    >
      <Menu aria-hidden="true" />
    </button>
  );
}

export default function Sidebar({
  page,
  setPage,
  profile,
  onLogout,
  unread,
  messageUnread = 0,
  web,
  mobileNavOpen = false,
  setMobileNavOpen = () => {},
}) {
  const [narrow, setNarrow] = useState(
    () => window.matchMedia("(max-width: 900px)").matches,
  );
  const panel = useRef(null);
  const closeButton = useRef(null);
  const open = narrow && mobileNavOpen;

  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const update = () => {
      setNarrow(query.matches);
      if (!query.matches) setMobileNavOpen(false);
    };
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [setMobileNavOpen]);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    panel.current?.querySelector('nav [aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", behavior: "instant" });
    const main = document.querySelector(".main-shell");
    const previousInert = main?.inert;
    if (main) main.inert = true;
    const keyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileNavOpen(false);
      }
      if (event.key === "Tab") {
        const buttons = Array.from(
          panel.current?.querySelectorAll("button:not(:disabled), a[href]") ||
            [],
        );
        if (!buttons.length) return;
        const first = buttons[0];
        const last = buttons.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", keyDown);
    return () => {
      document.removeEventListener("keydown", keyDown);
      if (main) main.inert = previousInert || false;
      document.getElementById("mobile-nav-toggle")?.focus();
    };
  }, [open, setMobileNavOpen]);

  function navigate(id) {
    setMobileNavOpen(false);
    setPage(id);
  }
  return (
    <>
      {open && (
        <div
          className="mobile-nav-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className="sidebar primary-navigation-drawer"
        id="primary-navigation-drawer"
        ref={panel}
        data-open={open}
        role={narrow ? "dialog" : undefined}
        aria-label={narrow ? "CrewDeck navigation" : undefined}
        aria-modal={open || undefined}
      >
        <div className="sidebar-brand">
          <BrandMark className="sidebar-brand-mark" />
          <strong>CrewDeck</strong>
          <button
            className="mobile-nav-close"
            type="button"
            ref={closeButton}
            aria-label="Close navigation"
            title="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="Primary navigation">
          {profile?.rank?.toLowerCase() === "captain" && (
            <button
              type="button"
              className={page === "captain" ? "nav-item active" : "nav-item"}
              aria-current={page === "captain" ? "page" : undefined}
              aria-label="Captain Panel"
              title="Captain Panel"
              onClick={() => navigate("captain")}
            >
              <LockKeyhole />
              <span>Captain Panel</span>
            </button>
          )}
          {groups.map((group) => (
            <section className="nav-group" key={group.label}>
              <span>{group.label}</span>
              {group.items.map(([id, label, Icon]) => (
                <button
                  type="button"
                  className={page === id ? "nav-item active" : "nav-item"}
                  aria-current={page === id ? "page" : undefined}
                  aria-label={label}
                  title={label}
                  onClick={() => navigate(id)}
                  key={id}
                >
                  <Icon />
                  <span>{label}</span>
                  {id === "messages" && messageUnread > 0 && (
                    <b>{messageUnread > 99 ? "99+" : messageUnread}</b>
                  )}
                  {id === "notifications" && unread > 0 && (
                    <b>{unread > 99 ? "99+" : unread}</b>
                  )}
                </button>
              ))}
            </section>
          ))}
          <section className="nav-group">
            <span>VRChat</span>
            <button
              type="button"
              className={
                page === "control-center" ? "nav-item active" : "nav-item"
              }
              aria-current={page === "control-center" ? "page" : undefined}
              aria-label="Control Center"
              title="Control Center"
              onClick={() => navigate("control-center")}
            >
              <Gauge />
              <span>Control Center</span>
            </button>
          </section>
        </nav>
        <div className="sidebar-footer">
          <button
            type="button"
            className={
              page === "profile" ? "profile-chip active" : "profile-chip"
            }
            aria-current={page === "profile" ? "page" : undefined}
            aria-label="My profile"
            title="My profile"
            onClick={() => navigate("profile")}
          >
            <Avatar profile={profile} size={40} />
            <span>
              <strong>{profile?.username || "Crew member"}</strong>
              <small>{profile?.rank || "Crew"}</small>
            </span>
          </button>
          <div className="footer-actions">
            {web && (
              <a
                className="sidebar-website-link"
                href="/Home.html"
                aria-label="Return to website"
                title="Return to website"
              >
                <ExternalLink aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              aria-current={page === "settings" ? "page" : undefined}
              onClick={() => navigate("settings")}
              title="App settings"
              aria-label="App settings"
              className={page === "settings" ? "active" : ""}
            >
              <Settings />
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                onLogout();
              }}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
