import { useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { CARD_GUIDEBOOK, type AuthUser, type NinjaCard } from '@notn/shared';
import { AdminModal } from './components/AdminModal.js';
import { AuthModal } from './components/AuthModal.js';
import { BrushSafeText, NinjaCardFrame } from './components/CardFrame.js';
import { GameTable } from './components/GameTable.js';
import { GuidebookModal } from './components/GuidebookModal.js';
import { HomeScreen } from './components/HomeScreen.js';
import { LeaderboardModal } from './components/LeaderboardModal.js';
import { LobbyScreen } from './components/LobbyScreen.js';
import { ProfileModal } from './components/ProfileModal.js';
import { SeatMenuModal } from './components/SeatMenuModal.js';
import { SettingsModal } from './components/SettingsModal.js';
import {
  hasSeenTutorial,
  TutorialOverlay,
} from './components/TutorialOverlay.js';
import { useGameRoom } from './hooks/useGameRoom.js';
import { fetchAuthSession } from './lib/api.js';
import { getDemoFixture } from './lib/demo-views.js';
import {
  usePlayerPreferences,
  type TitleFontChoice,
} from './lib/player-settings.js';
import {
  getDemoScreenFromUrl,
  getRoomCodeFromUrl,
  getSavedPlayerName,
  savePlayerName,
  setRoomCodeInUrl,
} from './lib/session.js';

export function App() {
  const demoScreen = getDemoScreenFromUrl();
  const demoFixture = demoScreen ? getDemoFixture(demoScreen) : null;

  const { prefs, updatePrefs, toggleMute } = usePlayerPreferences();

  // Optional ?font=brush|classic|plain override in demo mode for automated font verification & previews
  useEffect(() => {
    if (!demoScreen) return;
    const rawFont = new URLSearchParams(window.location.search).get('font');
    if (rawFont === 'brush' || rawFont === 'classic' || rawFont === 'plain') {
      document.documentElement.setAttribute('data-title-font', rawFont as TitleFontChoice);
    }
  }, [demoScreen]);

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(
    () => demoFixture?.demoUser ?? null,
  );
  const [testControlsEnabled, setTestControlsEnabled] = useState(false);
  const isPreviewFrame =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('preview') === '1';
  const [playerName, setPlayerName] = useState<string>(() => getSavedPlayerName());
  const [roomCode, setRoomCode] = useState<string | null>(() => {
    const fromUrl = getRoomCodeFromUrl();
    return fromUrl && getSavedPlayerName() ? fromUrl : null;
  });
  const [initialRejoinCode, setInitialRejoinCode] = useState<string | null>(null);
  const [spectateOnly, setSpectateOnly] = useState<boolean>(false);
  const [prefillCode] = useState<string>(() => getRoomCodeFromUrl() ?? '');
  const [guidebookOpen, setGuidebookOpen] = useState<boolean>(
    () => Boolean(demoFixture?.openGuidebook),
  );
  const [tutorialOpen, setTutorialOpen] = useState<boolean>(
    () => Boolean(demoFixture?.openTutorial),
  );
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(
    () => Boolean(demoFixture?.openAuth),
  );
  const [profileModalId, setProfileModalId] = useState<string | null>(
    () => demoFixture?.demoProfile?.id ?? null,
  );
  const [leaderboardOpen, setLeaderboardOpen] = useState<boolean>(
    () => Boolean(demoFixture?.demoLeaderboard),
  );
  const [settingsOpen, setSettingsOpen] = useState<boolean>(
    () => Boolean(demoFixture?.openSettings),
  );
  const [adminOpen, setAdminOpen] = useState<boolean>(
    () => Boolean(demoFixture?.demoAdminRooms),
  );
  const [seatMenuOpen, setSeatMenuOpen] = useState(false);

  // Load authenticated account session (if HttpOnly cookie is present)
  useEffect(() => {
    if (demoFixture) return;
    let cancelled = false;
    fetchAuthSession().then(({ user, testControlsEnabled: testEnabled }) => {
      if (cancelled) return;
      setTestControlsEnabled(testEnabled);
      if (!user) return;
      setCurrentUser(user);
      setPlayerName(user.displayName);
      savePlayerName(user.displayName);
      const fromUrl = getRoomCodeFromUrl();
      if (fromUrl) {
        setRoomCode((prev) => prev ?? fromUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [demoFixture]);

  const effectivePlayerName = currentUser ? currentUser.displayName : playerName;

  const room = useGameRoom(
    demoFixture ? null : roomCode,
    effectivePlayerName,
    initialRejoinCode,
    spectateOnly,
  );

  // Auto-open the short skippable first-game tutorial the first time a player enters an active round
  // (never auto-pop inside admin test tables or device preview iframes)
  useEffect(() => {
    if (demoFixture || isPreviewFrame || room.testMeta?.enabled) return;
    if (room.view && room.view.phase !== 'LOBBY' && !hasSeenTutorial()) {
      setTutorialOpen(true);
    }
  }, [demoFixture, isPreviewFrame, room.testMeta?.enabled, room.view?.phase]);

  const handleAuthenticated = (user: AuthUser) => {
    setCurrentUser(user);
    setPlayerName(user.displayName);
    savePlayerName(user.displayName);
  };

  const handleSignedOut = () => {
    setCurrentUser(null);
    setAdminOpen(false);
  };

  const handleEnterRoom = (
    code: string,
    name: string,
    rejoinCode?: string,
    asSpectator = false,
  ) => {
    savePlayerName(name);
    setPlayerName(name);
    setInitialRejoinCode(rejoinCode ?? null);
    setSpectateOnly(asSpectator);
    setRoomCode(code);
    setRoomCodeInUrl(code);
  };

  const handleLeaveHome = () => {
    setRoomCode(null);
    setInitialRejoinCode(null);
    setSpectateOnly(false);
    setSeatMenuOpen(false);
    setRoomCodeInUrl(null);
  };

  const wrapMotion = (node: React.ReactNode) => (
    <MotionConfig reducedMotion={prefs.reduceMotion ? 'always' : 'user'}>
      {node}
    </MotionConfig>
  );

  // Demo gallery of all 13 Ninja cards at sm, md, and lg for automated readability & touch-target checks
  if (demoScreen === 'card-gallery') {
    const allCards: NinjaCard[] = CARD_GUIDEBOOK.map((entry) => ({
      id: `gallery-${entry.kind.toLowerCase()}`,
      kind: entry.kind,
      category: entry.category,
      name: entry.name,
      initiative: entry.numbers ? entry.numbers[0]! : null,
      description: entry.printedText,
    }));
    return wrapMotion(
      <main
        data-testid="card-gallery"
        className="min-h-[100dvh] space-y-6 bg-night-deep p-4 text-moon-cream"
      >
        <header>
          <h1 className="font-brush text-2xl text-gold-bright">
            <BrushSafeText text="Ninja Card Gallery (All 13 Cards)" />
          </h1>
          <p className="text-xs text-moon-muted">
            Rendered at sm, md, and lg to verify full card names and unobstructed art.
          </p>
        </header>
        {(['sm', 'md', 'lg'] as const).map((sz) => (
          <section key={sz} data-testid={`gallery-row-${sz}`} className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-widest text-gold-bright">
              Size: {sz}
            </h2>
            <div className="flex flex-wrap gap-3">
              {allCards.map((card) => (
                <NinjaCardFrame
                  key={`${sz}-${card.id}`}
                  card={card}
                  size={sz}
                  onClick={() => {}}
                  onExplain={() => {}}
                />
              ))}
            </div>
          </section>
        ))}
      </main>,
    );
  }

  // Demo mode for visual/Playwright screenshot verification of every screen
  if (demoFixture) {
    return wrapMotion(
      <>
        {demoFixture.view.phase === 'LOBBY' ? (
          <LobbyScreen
            view={demoFixture.view}
            playerId={demoFixture.playerId}
            currentUser={currentUser}
            error={null}
            muted={prefs.muted}
            onToggleMute={toggleMute}
            onAction={() => {}}
            onOpenGuidebook={() => setGuidebookOpen(true)}
            onOpenSeatMenu={() => setSeatMenuOpen(true)}
            onOpenLeaderboard={() => setLeaderboardOpen(true)}
            onOpenProfile={(id) => setProfileModalId(id)}
            onOpenSettings={() => setSettingsOpen(true)}
            onLeaveHome={() => {}}
          />
        ) : (
          <GameTable
            view={demoFixture.view}
            playerId={demoFixture.playerId}
            secondsLeft={demoFixture.view.deadline !== null ? 14 : null}
            error={null}
            muted={prefs.muted}
            onToggleMute={toggleMute}
            onAction={() => {}}
            onOpenGuidebook={() => setGuidebookOpen(true)}
            onOpenSeatMenu={() => setSeatMenuOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onReturnHome={() => {}}
            initialExplainCard={demoFixture.explainCard ?? null}
            initialPeekResult={demoFixture.initialPeekResult ?? null}
            initialKillMoment={demoFixture.initialKillMoment ?? null}
          />
        )}
        <GuidebookModal
          open={guidebookOpen}
          initialTab={demoFixture.guidebookTab ?? 'cards'}
          onClose={() => setGuidebookOpen(false)}
        />
        <TutorialOverlay
          open={tutorialOpen}
          onClose={() => setTutorialOpen(false)}
        />
        <AuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={handleAuthenticated}
        />
        <ProfileModal
          open={profileModalId !== null}
          profileId={profileModalId}
          currentUser={currentUser}
          demoProfile={demoFixture.demoProfile ?? null}
          onClose={() => setProfileModalId(null)}
          onUserUpdated={handleAuthenticated}
          onSignedOut={handleSignedOut}
        />
        <LeaderboardModal
          open={leaderboardOpen}
          currentUser={currentUser}
          demoLeaderboard={demoFixture.demoLeaderboard ?? null}
          onClose={() => setLeaderboardOpen(false)}
          onSelectProfile={(id) => {
            setLeaderboardOpen(false);
            setProfileModalId(id);
          }}
          onRequireSignIn={() => {
            setLeaderboardOpen(false);
            setAuthModalOpen(true);
          }}
        />
        <SettingsModal
          open={settingsOpen}
          prefs={prefs}
          onUpdate={updatePrefs}
          onClose={() => setSettingsOpen(false)}
        />
        <AdminModal
          open={adminOpen}
          currentUser={currentUser}
          demoRooms={demoFixture.demoAdminRooms ?? null}
          onClose={() => setAdminOpen(false)}
        />
        <SeatMenuModal
          open={seatMenuOpen}
          onClose={() => setSeatMenuOpen(false)}
          roomCode={demoFixture.view.roomCode}
          playerId={demoFixture.playerId}
          isHost={demoFixture.view.hostId === demoFixture.playerId}
          rejoinCode="K7M4QP"
          players={demoFixture.view.players}
          waitingGuests={[]}
          onClaimWithRejoinCode={() => {}}
          onReassignSeat={() => {}}
        />
      </>,
    );
  }

  // Already seated in another active room
  if (room.alreadyInRoomCode) {
    return wrapMotion(
      <div className="safe-shell flex flex-col items-center justify-center bg-night-deep px-4 text-center">
        <div className="paper-panel paper-deckled max-w-sm space-y-4 overflow-hidden rounded-2xl border border-gold-seal/70 p-6">
          <h1 className="font-brush relative text-xl text-moon-cream">
            Already in Room{' '}
            <span className="font-mono font-extrabold text-gold-bright">
              {room.alreadyInRoomCode}
            </span>
          </h1>
          <p className="relative text-sm text-moon-muted">
            {room.alreadyInRoomMessage ??
              `You can only play one active game at a time. Return to room ${room.alreadyInRoomCode} or leave its lobby first.`}
          </p>
          <div className="relative flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() =>
                handleEnterRoom(
                  room.alreadyInRoomCode!,
                  effectivePlayerName || 'Player',
                )
              }
              className="btn-seal px-4 py-2 text-sm"
            >
              Return to {room.alreadyInRoomCode}
            </button>
            <button
              type="button"
              onClick={handleLeaveHome}
              className="btn-tab px-4 py-2 text-sm"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>,
    );
  }

  // Room closed by admin, expired, private test table, or not found
  if (
    room.roomClosedReason ||
    room.errorCode === 'ROOM_NOT_FOUND' ||
    room.errorCode === 'ROOM_EXPIRED' ||
    room.errorCode === 'TEST_TABLE_PRIVATE'
  ) {
    const title = room.roomClosedReason
      ? 'Room Closed'
      : room.errorCode === 'TEST_TABLE_PRIVATE'
        ? 'Private Test Table'
        : room.errorCode === 'ROOM_EXPIRED'
          ? 'Room Expired'
          : 'Room Not Found';
    const message =
      room.roomClosedReason ??
      room.error ??
      'This room is no longer available.';
    return wrapMotion(
      <div className="safe-shell flex flex-col items-center justify-center bg-night-deep px-4 text-center">
        <div className="paper-panel paper-deckled max-w-sm space-y-4 overflow-hidden rounded-2xl border border-seal-crimson/70 p-6">
          <h1 className="font-brush relative text-xl text-moon-cream">{title}</h1>
          <p className="relative text-sm text-moon-muted">{message}</p>
          <button
            type="button"
            onClick={handleLeaveHome}
            className="btn-seal relative px-5 py-2.5 text-sm"
          >
            Back to Home
          </button>
        </div>
      </div>,
    );
  }

  // Daily Durable Object free-tier cap or transient room-service unavailability (no retry loop!)
  if (room.connectionError && !room.view) {
    return wrapMotion(
      <div className="safe-shell flex flex-col items-center justify-center bg-night-deep px-4 text-center">
        <div
          data-testid="room-limit-card"
          className="paper-panel paper-deckled max-w-md space-y-4 overflow-hidden rounded-2xl border border-gold-seal/70 p-6"
        >
          <h1 className="font-brush relative text-xl text-moon-cream">
            {room.connectionErrorCode === 'DAILY_LIMIT'
              ? 'Game Rooms Temporarily Paused'
              : 'Could Not Connect to Room'}
          </h1>
          <p className="relative text-sm text-moon-muted">
            {room.connectionError}
          </p>
          <div className="relative flex flex-wrap justify-center gap-2">
            <button
              type="button"
              data-testid="try-again-btn"
              onClick={room.retryConnection}
              className="btn-seal px-4 py-2 text-sm"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={handleLeaveHome}
              className="btn-tab px-4 py-2 text-sm"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>,
    );
  }

  // Room full (11/11 seats) — offer Spectator mode or Back to Home
  if (room.errorCode === 'ROOM_FULL' && !room.view && roomCode) {
    return wrapMotion(
      <div className="safe-shell flex flex-col items-center justify-center bg-night-deep px-4 text-center">
        <div className="paper-panel paper-deckled max-w-sm space-y-4 overflow-hidden rounded-2xl border border-gold-seal/70 p-6">
          <h1 className="font-brush relative text-xl text-moon-cream">
            Room{' '}
            <span className="font-mono font-extrabold text-gold-bright">
              {roomCode}
            </span>{' '}
            is Full
          </h1>
          <p className="relative text-sm text-moon-muted">
            All 11 seats are taken. You can watch as a spectator with public table info only.
          </p>
          <div className="relative flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => setSpectateOnly(true)}
              className="btn-seal px-4 py-2 text-sm"
            >
              Watch as Spectator
            </button>
            <button
              type="button"
              onClick={handleLeaveHome}
              className="btn-tab px-4 py-2 text-sm"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>,
    );
  }

  // Kicked or replaced-by-another-tab/device notice
  if (room.kickedReason || room.replacedReason) {
    return wrapMotion(
      <div className="safe-shell flex flex-col items-center justify-center bg-night-deep px-4 text-center">
        <div className="paper-panel paper-deckled max-w-sm space-y-4 overflow-hidden rounded-2xl border border-seal-crimson/70 p-6">
          <h1 className="font-brush relative text-xl text-moon-cream">
            {room.kickedReason ? 'Removed from Room' : 'Seat Open Elsewhere'}
          </h1>
          <p className="relative text-sm text-moon-muted">
            {room.kickedReason ?? room.replacedReason}
          </p>
          <div className="relative flex flex-wrap justify-center gap-2">
            {room.replacedReason && !room.kickedReason && (
              <button
                type="button"
                onClick={room.reclaimHere}
                className="btn-seal px-4 py-2 text-sm"
              >
                Use This Tab Instead
              </button>
            )}
            <button
              type="button"
              onClick={handleLeaveHome}
              className={
                room.kickedReason
                  ? 'btn-seal px-5 py-2.5 text-sm'
                  : 'btn-tab px-4 py-2 text-sm'
              }
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>,
    );
  }

  // Home screen (not in a room yet)
  if (!roomCode) {
    return wrapMotion(
      <>
        <HomeScreen
          initialName={playerName}
          initialRoomCode={prefillCode}
          currentUser={currentUser}
          canCreateTestTable={Boolean(currentUser?.isAdmin || testControlsEnabled)}
          muted={prefs.muted}
          onToggleMute={toggleMute}
          onEnterRoom={handleEnterRoom}
          onOpenGuidebook={() => setGuidebookOpen(true)}
          onOpenTutorial={() => setTutorialOpen(true)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenProfile={() => {
            if (currentUser) setProfileModalId(currentUser.id);
          }}
          onOpenLeaderboard={() => setLeaderboardOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenAdmin={() => setAdminOpen(true)}
        />
        <GuidebookModal
          open={guidebookOpen}
          onClose={() => setGuidebookOpen(false)}
        />
        <TutorialOverlay
          open={tutorialOpen}
          onClose={() => setTutorialOpen(false)}
        />
        <AuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={handleAuthenticated}
        />
        <ProfileModal
          open={profileModalId !== null}
          profileId={profileModalId}
          currentUser={currentUser}
          onClose={() => setProfileModalId(null)}
          onUserUpdated={handleAuthenticated}
          onSignedOut={handleSignedOut}
        />
        <LeaderboardModal
          open={leaderboardOpen}
          currentUser={currentUser}
          onClose={() => setLeaderboardOpen(false)}
          onSelectProfile={(id) => {
            setLeaderboardOpen(false);
            setProfileModalId(id);
          }}
          onRequireSignIn={() => {
            setLeaderboardOpen(false);
            setAuthModalOpen(true);
          }}
        />
        <SettingsModal
          open={settingsOpen}
          prefs={prefs}
          onUpdate={updatePrefs}
          onClose={() => setSettingsOpen(false)}
        />
        <AdminModal
          open={adminOpen}
          currentUser={currentUser}
          onClose={() => setAdminOpen(false)}
        />
      </>,
    );
  }

  // Connecting spinner
  if (!room.view) {
    return wrapMotion(
      <div className="safe-shell flex flex-col items-center justify-center gap-3 bg-night-deep px-4 text-center">
        <p className="font-mono text-2xl font-extrabold tracking-[0.22em] text-gold-bright">
          {roomCode}
        </p>
        <p className="text-sm text-moon-muted">
          {room.status === 'connecting'
            ? 'Connecting to room…'
            : 'Reconnecting to room…'}
        </p>
        {room.error && <p className="text-xs text-rose-200">{room.error}</p>}
        <button
          type="button"
          onClick={handleLeaveHome}
          className="btn-tab px-3 py-1.5 text-xs"
        >
          Cancel
        </button>
      </div>,
    );
  }

  // Lobby or active GameTable
  return wrapMotion(
    <>
      {room.view.phase === 'LOBBY' ? (
        <LobbyScreen
          view={room.view}
          playerId={room.playerId}
          currentUser={currentUser}
          testMeta={room.testMeta}
          error={room.error}
          muted={prefs.muted}
          onToggleMute={toggleMute}
          onAction={room.sendAction}
          onSendTestMessage={room.sendTestMessage}
          onOpenGuidebook={() => setGuidebookOpen(true)}
          onOpenSeatMenu={() => setSeatMenuOpen(true)}
          onOpenLeaderboard={() => setLeaderboardOpen(true)}
          onOpenProfile={(id) => setProfileModalId(id)}
          onOpenSettings={() => setSettingsOpen(true)}
          onLeaveHome={handleLeaveHome}
        />
      ) : (
        <GameTable
          view={room.view}
          playerId={room.playerId}
          secondsLeft={room.secondsLeft}
          connected={room.status === 'connected'}
          actionPending={room.actionPending}
          error={room.error}
          muted={prefs.muted}
          testMeta={room.testMeta}
          isPreviewFrame={isPreviewFrame}
          onSendTestMessage={room.sendTestMessage}
          onToggleMute={toggleMute}
          onAction={room.sendAction}
          onOpenGuidebook={() => setGuidebookOpen(true)}
          onOpenSeatMenu={() => setSeatMenuOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onReturnHome={handleLeaveHome}
        />
      )}
      <GuidebookModal
        open={guidebookOpen}
        onClose={() => setGuidebookOpen(false)}
      />
      <TutorialOverlay
        open={tutorialOpen}
        onClose={() => setTutorialOpen(false)}
      />
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
      <ProfileModal
        open={profileModalId !== null}
        profileId={profileModalId}
        currentUser={currentUser}
        onClose={() => setProfileModalId(null)}
        onUserUpdated={handleAuthenticated}
        onSignedOut={handleSignedOut}
      />
      <LeaderboardModal
        open={leaderboardOpen}
        currentUser={currentUser}
        onClose={() => setLeaderboardOpen(false)}
        onSelectProfile={(id) => {
          setLeaderboardOpen(false);
          setProfileModalId(id);
        }}
        onRequireSignIn={() => {
          setLeaderboardOpen(false);
          setAuthModalOpen(true);
        }}
      />
      <SettingsModal
        open={settingsOpen}
        prefs={prefs}
        onUpdate={updatePrefs}
        onClose={() => setSettingsOpen(false)}
      />
      <AdminModal
        open={adminOpen}
        currentUser={currentUser}
        onClose={() => setAdminOpen(false)}
      />
      <SeatMenuModal
        open={seatMenuOpen}
        onClose={() => setSeatMenuOpen(false)}
        roomCode={room.view.roomCode}
        playerId={room.playerId}
        isHost={room.playerId !== null && room.view.hostId === room.playerId}
        rejoinCode={room.rejoinCode}
        players={room.view.players}
        waitingGuests={room.waitingGuests}
        onClaimWithRejoinCode={room.claimSeatWithRejoinCode}
        onReassignSeat={room.reassignSeat}
      />
    </>,
  );
}
