import { useState } from "react";
import { Plus, RefreshCw, Tv, Unplug } from "lucide-react";
import type { AccountView, Channel } from "../types";
import { useActions } from "../lib/context";
import { formatCompact, channelHandle } from "../lib/format";
import { Avatar } from "../components/ui";

export function Channels() {
  const actions = useActions();
  const { state } = actions;
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);

  const hasCredentials = state.settings.oauthClientId !== "" && state.settings.hasClientSecret;
  const totalChannels = state.accounts.reduce((sum, account) => sum + account.channels.length, 0);
  const connect = () => (hasCredentials ? void actions.connectGoogle() : actions.navigate("settings"));

  const sync = async (account: AccountView) => {
    setSyncingId(account.id);
    await actions.invoke("sync_account_channels", { accountId: account.id }, {
      success: `Channels refreshed for ${account.email}.`,
    });
    setSyncingId(null);
  };

  const disconnect = async (account: AccountView, channel: Channel) => {
    const ok = await actions.confirm({
      title: `Remove ${channel.title}?`,
      message: `${channel.title} will be removed from ChannelPilot and its queued uploads cancelled. The channel and its videos stay on YouTube.`,
      confirmLabel: "Remove channel",
      danger: true,
    });
    if (!ok) return;
    setDisconnectingId(channel.id);
    await actions.invoke("disconnect_channel", { channelId: channel.id }, {
      success: `${channel.title} removed.`,
    });
    setDisconnectingId(null);
  };

  if (totalChannels === 0) {
    return (
      <div className="page-stack">
        <section className="card empty-state channels-empty">
          <span className="empty-icon">
            <Tv size={28} />
          </span>
          <h3>No channels yet</h3>
          <p>Add a Google account to get started.</p>
          <button className="btn btn-primary" onClick={connect} disabled={actions.connecting}>
            <Plus size={17} />
            {hasCredentials ? (actions.connecting ? "Waiting for your browser…" : "Add channel") : "Set up Google"}
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="page-stack">
      <div className="channels-grid">
        {state.accounts.flatMap((account) =>
          account.channels.map((channel) => {
            const syncing = syncingId === account.id;
            const busy = disconnectingId === channel.id;
            return (
              <article key={channel.id} className="card channel-card">
                <button
                  className="channel-card-main"
                  onClick={() => actions.selectChannel(channel.id, "library")}
                  title={`Open ${channel.title}'s videos`}
                >
                  <Avatar src={channel.thumbnail} name={channel.title} size={62} />
                  <span className="channel-card-copy">
                    <strong>{channel.title}</strong>
                    <span>{channel.handle ? channelHandle(channel.handle) : account.email}</span>
                  </span>
                </button>

                <div className="channel-card-stats">
                  <div>
                    <span>Subscribers</span>
                    <strong>{formatCompact(channel.subscriberCount ?? 0)}</strong>
                  </div>
                  <div>
                    <span>Videos</span>
                    <strong>{formatCompact(channel.videoCount ?? 0)}</strong>
                  </div>
                  <div>
                    <span>Views</span>
                    <strong>{formatCompact(channel.viewCount ?? 0)}</strong>
                  </div>
                </div>

                <div className="channel-card-foot">
                  <span className="channel-card-mail" title={account.email}>
                    {account.email}
                  </span>
                  <div className="channel-card-actions">
                    <button
                      className="icon-btn"
                      onClick={() => void sync(account)}
                      disabled={syncing || busy}
                      aria-label={`Refresh ${channel.title}`}
                      title="Refresh channel"
                    >
                      <RefreshCw size={15} className={syncing ? "spin" : ""} />
                    </button>
                    <button
                      className="icon-btn is-danger"
                      onClick={() => void disconnect(account, channel)}
                      disabled={busy}
                      aria-label={`Remove ${channel.title}`}
                      title="Remove channel"
                    >
                      <Unplug size={15} />
                    </button>
                  </div>
                </div>
              </article>
            );
          }),
        )}

      </div>
    </div>
  );
}
