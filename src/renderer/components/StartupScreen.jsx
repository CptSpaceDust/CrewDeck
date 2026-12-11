import mayuUpdateDesk from "../assets/mayu/mayu-update-desk.png";

export default function StartupScreen() {
  return (
    <main
      className="startup-screen"
      role="status"
      aria-live="polite"
      aria-label="CrewDeck is starting"
    >
      <div className="startup-horizon" aria-hidden="true" />
      <section className="startup-sequence" aria-hidden="true">
        <img className="startup-artwork" src={mayuUpdateDesk} alt="" />
        <div className="startup-brand-frame">
          <span>CREWDECK</span>
          <small>Establishing your private crew link</small>
          <div className="startup-scan-line" />
        </div>
        <div className="startup-progress">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      </section>
    </main>
  );
}
