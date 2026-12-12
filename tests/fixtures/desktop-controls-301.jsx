import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import MessageComposer from "../../src/renderer/components/MessageComposer";
import CaptainControls from "../../src/renderer/components/CaptainControls";
import CallAudioControls from "../../src/renderer/components/CallAudioControls";
import "../../src/renderer/styles.css";
import "../../src/renderer/space-glass.css";
import "../../src/renderer/captain-shared.css";
import "../../src/renderer/captain.css";
import "../../src/renderer/captain-desktop.css";

const user = { id: "captain-test", username: "Fixture Captain" };
const devices = [
  { deviceId: "mic", kind: "audioinput", label: "Conference microphone with a deliberately long device label" },
  { deviceId: "speaker", kind: "audiooutput", label: "USB speakers with a deliberately long device label" },
];
function AudioFixture() {
  const [value, setValue] = useState({ audioinput: "mic", audiooutput: "speaker" });
  const [ptt, setPtt] = useState(false);
  return (
    <CallAudioControls devices={devices} input={value.audioinput} output={value.audiooutput}
      onDeviceChange={(kind, next) => {
        window.testDevice = [kind, next];
        setValue((previous) => ({ ...previous, [kind]: next }));
      }}
      pushToTalk={ptt} pushToTalkLabel="Left Alt" onPushToTalkChange={setPtt} />
  );
}
createRoot(document.getElementById("root")).render(
  <main style={{ width: "min(100%, 850px)", margin: "0 auto" }}>
    <MessageComposer id="fixture" user={user} people={[user]} placeholder="Message"
      onSend={async (event) => { window.testSent = event.currentTarget?.message?.value || true; return true; }} />
    <AudioFixture />
    <CaptainControls data={{ settings: {} }} user={user} run={async () => true} onNotice={() => {}} onRefresh={() => {}} />
  </main>,
);
