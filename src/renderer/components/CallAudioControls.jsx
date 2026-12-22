import { ChevronDown, Mic, Volume2 } from "lucide-react";

function DevicePicker({ devices, kind, label, icon: Icon, value, onChange }) {
  return (
    <label className="call-device-select">
      <span className="call-device-label"><Icon aria-hidden="true" />{label}</span>
      <span className="call-device-field">
        <select value={value} onChange={(event) => onChange(kind, event.target.value)}>
          <option value="">System default</option>
          {devices.filter((device) => device.kind === kind).map((device, index) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label || (kind === "audioinput" ? "Microphone " : "Speaker ") + (index + 1)}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    </label>
  );
}

export default function CallAudioControls({
  devices, input, output, onDeviceChange, pushToTalk, pushToTalkLabel, onPushToTalkChange,
}) {
  return (
    <section className="call-preference-row" aria-label="Call audio settings">
      <div className="call-device-grid">
        <DevicePicker devices={devices} kind="audioinput" label="Microphone" icon={Mic} value={input} onChange={onDeviceChange} />
        <DevicePicker devices={devices} kind="audiooutput" label="Speakers" icon={Volume2} value={output} onChange={onDeviceChange} />
      </div>
      <label className="call-push-to-talk">
        <input type="checkbox" role="switch" aria-label="Push to talk" checked={pushToTalk} onChange={(event) => onPushToTalkChange(event.target.checked)} />
        <span className="call-toggle-track" aria-hidden="true" />
        <span className="call-toggle-copy">
          <strong>Push to talk</strong>
          <small>{pushToTalk ? "Hold the key to speak" : "Use a key to speak instead of an open mic"}</small>
        </span>
        <kbd>{pushToTalkLabel}</kbd>
      </label>
    </section>
  );
}
