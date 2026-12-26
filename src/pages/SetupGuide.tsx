import {
  ArrowUpRight,
  BookOpen,
  Clock3,
  ExternalLink,
  KeyRound,
  ListChecks,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { OAUTH_SETUP_LINKS } from "../lib/constants";
import { Modal } from "../components/Modal";

interface SetupGuideProps {
  open: boolean;
  onClose: () => void;
  onOpenExternal: (url: string) => void;
}

const STEPS = [
  {
    title: "Create or choose a Google Cloud project",
    body: "Go to Google Cloud Console and create a project (or pick an existing one). Everything for ChannelPilot lives in this project: its OAuth client and its YouTube API quota.",
    link: "https://console.cloud.google.com/projectcreate",
    linkLabel: "Create project",
  },
  {
    title: "Enable YouTube Data API v3",
    body: "Open APIs & Services → Library, search for “YouTube Data API v3” and press Enable. Without this, channel listing and uploads fail with an access error.",
    link: OAUTH_SETUP_LINKS.library,
    linkLabel: "Open API Library",
  },
  {
    title: "Set up Google Auth Platform (OAuth consent screen)",
    body: "Open Google Auth Platform → Get started. Set an app name and support email, choose External as the user type, and add your own email as a contact. On the Audience page, add the Gmail address (the owner of any Brand Accounts) as a test user for every identity you plan to connect while the app is in Testing.",
    link: OAUTH_SETUP_LINKS.consent,
    linkLabel: "Open Google Auth Platform",
  },
  {
    title: "Add the scope ChannelPilot needs",
    body: "Open Data Access → Add or remove scopes and add only https://www.googleapis.com/auth/youtube.force-ssl. Do not add openid, email or profile scopes: Google blocks Brand Account selection when an OAuth request mixes in non-YouTube scopes. This one scope lets ChannelPilot list the channel, upload and edit videos, set thumbnails, add subtitles and manage playlists. It never reads Gmail messages.",
    link: "https://console.cloud.google.com/auth/scopes",
    linkLabel: "Open Data Access",
  },
  {
    title: "Create a Desktop app OAuth client",
    body: "Go to Clients → Create client. Choose Application type: Desktop app, give it a name like “ChannelPilot”, then Create. Download the JSON file. It contains an “installed” section with the client ID and secret ChannelPilot needs.",
    link: OAUTH_SETUP_LINKS.credentials,
    linkLabel: "Open Clients",
  },
  {
    title: "Import the client into ChannelPilot",
    body: "In ChannelPilot → Settings → Google OAuth client, press Import client JSON and pick the file you downloaded, then Save credentials. The secret is encrypted with Windows DPAPI for your Windows user before it's stored.",
    link: null,
    linkLabel: null,
  },
  {
    title: "Add each Google account",
    body: "Go to Channels → Add Google account. Your browser opens Google's account chooser. Pick the Gmail account to connect its default channel, or pick a Brand Account listed under your Gmail to connect that channel, then approve the YouTube permission. Google authorizes one channel identity per sign-in, so repeat Add Google account for every Brand Account channel you want to manage. Brand Accounts appear in the chooser after you choose the Gmail account that owns them.",
    link: null,
    linkLabel: null,
  },
];

export function SetupGuide({ open, onClose, onOpenExternal }: SetupGuideProps) {
  return (
    <Modal
      open={open}
      title="Connect Google & YouTube in 7 steps"
      eyebrow="Setup guide"
      description="You only need to do this once. It takes about five minutes and costs nothing — Google Cloud's default YouTube quota is free."
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="modal-foot-note">
            <ShieldCheck size={14} /> Your OAuth client stays on this PC.
          </span>
          <button className="btn btn-primary" onClick={onClose}>
            Got it
          </button>
        </>
      }
    >
      <div className="guide-layout">
        <ol className="guide-steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <span className="guide-num">{index + 1}</span>
              <div className="guide-copy">
                <h4>{step.title}</h4>
                <p>{step.body}</p>
                {step.link && (
                  <button className="link-btn" onClick={() => onOpenExternal(step.link!)}>
                    {step.linkLabel} <ArrowUpRight size={14} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>

        <aside className="guide-aside">
          <div className="guide-box guide-box-warn">
            <div className="guide-box-title">
              <TriangleAlert size={16} /> “Google hasn't verified this app”
            </div>
            <p>
              This is normal for a personal OAuth client that hasn't gone through Google's verification review. On the consent screen press <strong>Advanced</strong> → <strong>Go to … (unsafe)</strong>, then allow the YouTube permission. Only do this for the Google Cloud project you created yourself.
            </p>
          </div>

          <div className="guide-box">
            <div className="guide-box-title">
              <Clock3 size={16} /> Testing vs. production
            </div>
            <p>
              In <strong>Testing</strong> mode, Google expires refresh tokens after about 7 days for external apps. When that happens ChannelPilot reports that Google no longer accepts the saved authorization: disconnect the account on Channels and click <strong>Add Google account</strong> to sign in again. To avoid weekly reconnects, publish the app in Google Auth Platform → Audience; Google may show an unverified-app warning until the app passes verification.
            </p>
          </div>

          <div className="guide-box">
            <div className="guide-box-title">
              <ListChecks size={16} /> Daily upload quota
            </div>
            <p>
              A new project gets <strong>100 uploads per day</strong> in a dedicated upload quota, plus <strong>10,000 general quota units per day</strong> for everything else. A video upload uses one upload from the first pool; captions cost 400 general units each, and a thumbnail or playlist item 50 each. Both pools reset at midnight Pacific Time and are shared by every channel and account using that project. Need more? Request a quota extension on the YouTube Data API v3 quotas page.
            </p>
            <button className="link-btn" onClick={() => onOpenExternal(OAUTH_SETUP_LINKS.quota)}>
              Open quota page <ExternalLink size={13} />
            </button>
          </div>

          <div className="guide-box">
            <div className="guide-box-title">
              <KeyRound size={16} /> Quick fixes
            </div>
            <ul className="guide-fixes">
              <li><strong>Service unavailable</strong> — Google blocked a Brand Account because the sign-in asked for non-YouTube scopes. Make sure you're on the latest build and only youtube.force-ssl is requested; remove ChannelPilot at myaccount.google.com/permissions and try again.</li>
              <li><strong>redirect_uri_mismatch</strong> — you used a Web application client. Create a Desktop app client instead.</li>
              <li><strong>access_denied</strong> — the Gmail address isn't in the test users list, or the consent screen wasn't completed.</li>
              <li><strong>invalid_grant</strong> — the sign-in expired or was revoked. Disconnect the account on Channels, then add it again.</li>
              <li><strong>quotaExceeded</strong> — today's project quota is used up; wait for midnight Pacific Time or request more.</li>
              <li><strong>API not enabled</strong> — enable YouTube Data API v3 in the same project as the OAuth client.</li>
            </ul>
          </div>

          <button className="btn btn-soft btn-block" onClick={() => onOpenExternal("https://developers.google.com/youtube/v3/guides/uploading_a_video")}>
            <BookOpen size={15} /> YouTube upload docs <ExternalLink size={13} />
          </button>
        </aside>
      </div>
    </Modal>
  );
}
