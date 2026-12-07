import { matchesOwner } from './owner.js';
import { levels, levelLabel, normalizePlacement, practiceCeiling } from './curriculum.js';
import { $, escapeHtml as esc, showDialog, toast } from './ui.js';
import { renderTrends } from './trends.js';
import { instructorHistorySource, publishStudentHistory } from './roster-history.js';
import {
  inviteFromHash,
  instructorFromHash,
  inviteUrl,
  verifiedAccount,
  addStudent,
  listStudents,
  enrollmentFor,
  enroll,
  enableHistorySharing,
  publishProjection,
  studentSnapshot,
  instructorPracticeSetting,
  setInstructorPracticeSetting,
  reportProjection,
  readNotes,
  refreshNotes,
  stopSharing,
} from './roster.js';

function message(error, fallback) {
  // The SDK occasionally throws objects containing server metadata.
  return error instanceof Error ? error.message : fallback;
}
function dateText(time) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    time
  );
}
export function rosterPlacement(
  placement,
  assignment = null,
  highestPlacement = placement,
  resetPasses
) {
  const available = levelLabel(practiceCeiling(highestPlacement, assignment, resetPasses));
  const result = normalizePlacement(placement);
  if (!result) return { available, assessment: 'No placement yet.' };
  const level = levelLabel(result.grade);
  const assessment = result.passed
    ? `Assessed level · ${level}`
    : `Placement starting point · ${level}`;
  return { available, assessment };
}
function levelEditorHtml(setting) {
  if (!setting)
    return '<p role="alert">The practice setting could not be loaded. Select Refresh progress to try again.</p>';
  return (
    '<form id="roster-level-form"><label for="roster-practice-level">Highest practice level</label>' +
    '<div class="roster-form-row"><select id="roster-practice-level" aria-describedby="roster-level-help">' +
    '<option value="">Use quiz placement</option>' +
    levels.map(({ id, label }) => `<option value="${id}">${esc(label)}</option>`).join('') +
    '</select><button id="save-practice-level" class="primary">Save level</button></div>' +
    '<small id="roster-level-help">Choose Use quiz placement to keep the last assigned level and let the student unlock higher levels with new quizzes.</small>' +
    '<p id="roster-level-status" role="status"></p></form>'
  );
}
function connectLevelEditor(studentId, summary, setting, active, onSaved) {
  const select = $('roster-practice-level');
  const save = $('save-practice-level');
  const status = $('roster-level-status');
  function updateSave() {
    save.disabled = select.value === String(setting.level ?? '') && setting.delivery === 'ready';
  }
  function display(saved = false) {
    select.value = String(setting.level ?? '');
    const available = levelLabel(
      practiceCeiling(
        summary?.highestPlacement ?? summary?.placement,
        setting,
        summary?.resetPasses
      )
    );
    const source = setting.level === null ? 'Quiz placement' : 'Instructor assigned';
    const pending = setting.delivery !== 'ready';
    const availableStat = $('roster-available');
    if (availableStat) {
      availableStat.textContent = available;
      $('roster-available-label').textContent =
        `${pending ? 'Requested practice level' : 'Practice available through'} · ${source}`;
    }
    if (setting.delivery === 'needs-permission') {
      status.textContent = 'Save this level again to restore sharing.';
    } else if (pending) {
      status.textContent =
        'Waiting to sync. Have the student open their practice desk from the invitation, then reopen this record.';
    } else {
      status.textContent =
        saved || !availableStat ? `Practice through ${available} · ${source}` : '';
    }
    updateSave();
  }
  display();
  select.onchange = updateSave;
  $('roster-level-form').onsubmit = async (event) => {
    event.preventDefault();
    if (save.disabled || !active()) return;
    select.disabled = save.disabled = true;
    status.textContent = 'Saving practice level…';
    try {
      const next = await setInstructorPracticeSetting(
        studentId,
        select.value ? Number(select.value) : null
      );
      onSaved();
      if (!active()) return;
      setting = next;
      display(true);
    } catch (error) {
      if (active())
        status.textContent = message(error, 'The practice level could not be saved. Try again.');
    } finally {
      if (active()) {
        select.disabled = false;
        updateSave();
      }
    }
  };
}
function notesHtml(cache) {
  if (!cache?.report) return '<p>Generate notes from the student’s recent first reviews.</p>';
  const r = cache.report;
  return (
    '<p>' +
    esc(r.overview) +
    '</p>' +
    (r.strengths?.length
      ? '<h4>Strengths</h4><ul>' +
        r.strengths.map((s) => '<li>' + esc(s) + '</li>').join('') +
        '</ul>'
      : '') +
    (r.reviewAreas?.length
      ? '<h4>Recommended review</h4><ul>' +
        r.reviewAreas
          .map(
            (a) =>
              '<li><strong>' +
              esc(a.skill) +
              '</strong><br>' +
              esc(a.reason) +
              ' ' +
              esc(a.practice) +
              '</li>'
          )
          .join('') +
        '</ul>'
      : '') +
    '<small>' +
    esc(dateText(cache.at)) +
    ' · ' +
    Number(cache.sample) +
    ' recent review' +
    (cache.sample === 1 ? '' : 's') +
    ' · ' +
    Number(cache.reviewed) +
    ' reviewed at generation</small>'
  );
}

export function createRosterController({
  getUser,
  getSummary,
  getHistory = () => null,
  onOpenHistory,
  requestSignIn,
  requestAccountSwitch,
  onRole = () => {},
  onEnrollmentChange = () => {},
}) {
  let account = null,
    verifiedOwner = false,
    enrolled = null,
    session = 0,
    page = 0;
  let publication = Promise.resolve();
  let historyPublication = Promise.resolve();
  const validSession = (token, id) =>
    token === session && id === account && getUser()?.id === account;
  const currentView = (view, token, id) =>
    view === page &&
    validSession(token, id) &&
    $('dialog')?.open &&
    Boolean($('dialog-content')?.querySelector('.roster-view,.enrollment-view'));
  const hasInvite = () => Boolean(inviteFromHash(location.hash));
  function removeInvite() {
    if (hasInvite()) history.replaceState(history.state, '', location.pathname + location.search);
  }
  const switchInviteButton =
    '<button type="button" id="switch-invite-account" class="outline-btn">Switch account</button>';
  function offerInviteSwitch(title, explanation) {
    showDialog(
      'Student invitation',
      title,
      '<div class="enrollment-view"><p>' +
        esc(explanation) +
        '</p><div class="dialog-actions">' +
        switchInviteButton +
        '</div></div>'
    );
    $('switch-invite-account').onclick = () => requestAccountSwitch();
  }
  function screen(title, html) {
    showDialog('Instructor roster', title, '<div class="roster-view">' + html + '</div>');
  }
  function publish() {
    const id = account,
      token = session;
    if (!id || !enrolled?.handle || verifiedOwner) return Promise.resolve(false);
    publication = publication
      .catch(() => {})
      .then(async () => {
        if (!validSession(token, id) || !enrolled) return false;
        return publishProjection(id, getSummary());
      });
    // An offline upload can be retried on the next score, sync or sign-in.
    return publication.catch(() => false);
  }
  function publishHistory(attemptId) {
    const id = account,
      token = session,
      store = getHistory();
    const active = () =>
      validSession(token, id) && enrolled?.historyEnabled === true && getHistory() === store;
    if (!id || !store || verifiedOwner || !active()) return Promise.resolve(false);
    historyPublication = historyPublication
      .catch(() => false)
      .then(() => active() && publishStudentHistory(id, store, attemptId, active));
    return historyPublication.catch(() => false);
  }
  globalThis.addEventListener?.('online', () => {
    if (enrolled?.handle) {
      void publish();
      void publishHistory();
    } else if (getUser()?.id && !verifiedOwner) void onLogin(getUser());
  });
  async function onLogin(profile) {
    const token = ++session;
    page++;
    account = null;
    verifiedOwner = false;
    enrolled = null;
    onRole(false);
    if ($('dialog-content')?.querySelector('.roster-view,.enrollment-view')) $('dialog').close();
    if (!profile?.id) {
      if (hasInvite()) acceptInvite();
      return;
    }
    try {
      const id = await verifiedAccount(profile.id);
      if (token !== session || getUser()?.id !== id) return;
      const owner = await matchesOwner(id);
      if (token !== session || getUser()?.id !== id) return;
      account = id;
      verifiedOwner = owner;
      onRole(verifiedOwner);
      const connection = verifiedOwner ? null : await enrollmentFor(id);
      if (!validSession(token, id)) return;
      enrolled = connection;
      if (hasInvite()) acceptInvite();
      else if (enrolled?.handle) {
        void publish();
        void publishHistory();
      }
    } catch {
      if (token === session && hasInvite())
        offerInviteSwitch(
          'Reconnect your account',
          'Choose the student’s Puter account to open this invitation.'
        );
    }
  }
  async function acceptInvite() {
    const hash = location.hash,
      sessionAtOpen = session;
    const invite = inviteFromHash(hash);
    if (!invite) return;
    const instructor = instructorFromHash(hash);
    const validInstructor = await matchesOwner(instructor);
    if (hash !== location.hash || sessionAtOpen !== session) return;
    if (!validInstructor) {
      showDialog(
        'Student invitation',
        'Check this invitation',
        '<div class="enrollment-view"><p>This link does not identify the verified instructor. Ask your instructor for a new invitation.</p></div>'
      );
      return;
    }
    if (verifiedOwner) {
      offerInviteSwitch(
        'Open with the student’s account',
        'You’re signed in as the instructor. Switch to the student’s Puter account to accept this invitation.'
      );
      return;
    }
    if (enrolled && enrolled.id !== invite) {
      offerInviteSwitch(
        'Choose the student’s account',
        'The account signed in here already has a different student invitation. Choose the Puter account for this student.'
      );
      return;
    }
    if (enrolled?.id === invite && enrolled?.handle && enrolled.historyEnabled === true) {
      removeInvite();
      void onEnrollmentChange();
      void publish();
      void publishHistory();
      toast('This account is already connected to the instructor.');
      return;
    }
    const signed = Boolean(account);
    showDialog(
      'Student invitation',
      'Connect to the instructor',
      '<div class="enrollment-view">' +
        (signed ? '<p>Signed in as <strong>' + esc(getUser().name) + '</strong>.</p>' : '') +
        '<p>Your instructor can browse your past and future problems, including your submitted work and answers, tutor feedback, and questions you ask about a step. They can also view your placement and timed practice trends and set your highest practice level.</p>' +
        '<p>Your instructor can use OpenAI to summarize the shared results. You can stop sharing from your account.</p>' +
        '<p id="enroll-status" role="status"></p><div class="dialog-actions"><button id="accept-invite" class="primary">' +
        (signed ? 'Share progress and problem history' : 'Sign in to join') +
        '</button>' +
        (signed ? switchInviteButton : '') +
        '<button id="decline-invite" class="outline-btn">Not now</button></div></div>'
    );
    const token = session,
      id = account,
      view = ++page;
    if (signed) $('switch-invite-account').onclick = () => requestAccountSwitch();
    $('decline-invite').onclick = () => {
      page++;
      removeInvite();
      $('dialog').close();
    };
    $('accept-invite').onclick = async () => {
      if (!signed) {
        $('dialog').close();
        requestSignIn?.();
        return;
      }
      const button = $('accept-invite'),
        status = $('enroll-status'),
        switchButton = $('switch-invite-account'),
        declineButton = $('decline-invite');
      button.disabled = switchButton.disabled = declineButton.disabled = true;
      status.textContent = 'Connecting your account…';
      try {
        const alreadyConnected = enrolled?.id === invite && Boolean(enrolled.handle);
        const entry = await enroll(id, invite, instructor, { shareHistory: true });
        if (!validSession(token, id)) return;
        enrolled = entry;
        void onEnrollmentChange(alreadyConnected ? undefined : 'joined');
        const sent = await publish();
        void publishHistory();
        removeInvite();
        if (currentView(view, token, id)) $('dialog').close();
        toast(
          sent
            ? 'Connected. Your problem history will sync with your instructor.'
            : 'Connected. Progress will sync when your account is online.'
        );
      } catch (error) {
        if (!validSession(token, id)) return;
        const pending = await enrollmentFor(id).catch(() => null);
        if (!validSession(token, id)) return;
        if (pending) enrolled = pending;
        status.textContent = message(
          error,
          'Puter could not complete the share. Check your connection and try again.'
        );
        button.disabled = switchButton.disabled = declineButton.disabled = false;
      }
    };
  }
  async function showAdmin() {
    const token = session,
      id = account,
      view = ++page;
    if (!verifiedOwner || !id || getUser()?.id !== id) {
      toast('Sign in with the instructor account.');
      return;
    }
    screen('Student roster', '<p role="status">Loading students…</p>');
    try {
      const students = await listStudents();
      if (!currentView(view, token, id)) return;
      screen(
        'Student roster',
        '<div class="roster-students"><button class="roster-person" id="roster-self">My account</button>' +
          students
            .map(
              (s) =>
                '<button class="roster-person" data-student="' +
                s.id +
                '">' +
                esc(s.name) +
                '</button>'
            )
            .join('') +
          '</div><form id="roster-form"><label for="roster-name">New student name</label><div class="roster-form-row">' +
          '<input id="roster-name" required maxlength="70" autocomplete="off"><button id="roster-create" class="primary">Create invitation</button></div></form>' +
          '<p id="roster-status" role="status"></p>'
      );
      $('roster-self').onclick = () => detail('self');
      document
        .querySelectorAll('.roster-person[data-student]')
        .forEach((el) => (el.onclick = () => detail(el.dataset.student)));
      $('roster-form').onsubmit = async (e) => {
        e.preventDefault();
        const button = $('roster-create'),
          status = $('roster-status');
        button.disabled = true;
        try {
          const student = await addStudent($('roster-name').value);
          if (currentView(view, token, id)) await detail(student.id);
        } catch (error) {
          status.textContent = message(error, 'The invitation could not be created. Try again.');
          button.disabled = false;
        }
      };
    } catch (error) {
      if (currentView(view, token, id))
        screen(
          'Student roster',
          '<p role="alert">' +
            esc(message(error, 'Puter could not load the private roster. Reopen it to retry.')) +
            '</p>'
        );
    }
  }
  async function detail(studentId) {
    const token = session,
      id = account,
      view = ++page;
    screen('Student record', '<p role="status">Loading progress…</p>');
    try {
      const own = studentId === 'self';
      if (!(await matchesOwner(await verifiedAccount(id))))
        throw new Error('Verify your instructor account.');
      const data = own
        ? {
            student: { name: 'My account' },
            status: 'Your account',
            summary: reportProjection(getSummary()),
          }
        : await studentSnapshot(studentId);
      const canSetLevel = own || data.status === 'Invited' || data.status === 'Connected';
      const [cache, setting, link] = await Promise.all([
        readNotes(studentId),
        canSetLevel ? instructorPracticeSetting(studentId).catch(() => null) : null,
        data.status === 'Invited' ? inviteUrl(studentId, location.href, id) : null,
      ]);
      if (!currentView(view, token, id)) return;
      const s = data.summary;
      const highestPlacement = s?.highestPlacement ?? s?.placement;
      const placement = s && rosterPlacement(s.placement, setting, highestPlacement, s.resetPasses);
      const body =
        '<div class="roster-toolbar"><button id="roster-back" class="outline-btn">All students</button>' +
        '<button id="roster-reload" class="outline-btn">Refresh progress</button>' +
        (onOpenHistory && (own || data.status === 'Connected')
          ? '<button id="roster-history" class="outline-btn">Problem history</button>'
          : '') +
        '</div>' +
        (!own && data.status === 'Connected' && !data.historyEnabled
          ? '<p class="roster-status">Recent results are available. The student can share worksheets and step discussions from their account.</p>'
          : '') +
        '<p class="roster-status">' +
        esc(data.status) +
        (data.at ? ' · Updated ' + esc(dateText(data.at)) : '') +
        '</p>' +
        (link
          ? '<label for="roster-invite-url">Private invitation link</label><div class="roster-form-row"><input id="roster-invite-url" readonly>' +
            '<button class="outline-btn" id="roster-copy">Copy link</button></div><small>Send this link only to this student. The first account to connect claims the invitation.</small>'
          : '') +
        (canSetLevel ? levelEditorHtml(setting) : '') +
        (s
          ? '<div class="roster-stats"><div><strong>' +
            s.correct +
            ' / ' +
            s.reviewed +
            '</strong><span>First reviews correct</span></div>' +
            '<div><strong id="roster-available">' +
            (canSetLevel && !setting ? 'Unavailable' : esc(placement.available)) +
            '</strong><span id="roster-available-label">Practice available through</span></div></div>' +
            '<p class="roster-status">' +
            esc(placement.assessment) +
            '</p>' +
            '<h3>Recent reviews</h3>' +
            (s.recent.length
              ? '<ul class="roster-reviews">' +
                s.recent
                  .slice(0, 6)
                  .map(
                    (r) =>
                      '<li><span>' +
                      esc(levelLabel(r.grade)) +
                      ' · ' +
                      esc(r.skillLabel) +
                      '<small>' +
                      esc(r.day) +
                      '</small></span><strong>' +
                      (r.correct ? 'Correct' : 'Needs practice') +
                      '</strong></li>'
                  )
                  .join('') +
                '</ul>'
              : '<p>New first reviews will appear here.</p>') +
            '<div id="roster-trends"></div>'
          : '') +
        (s || cache
          ? '<section class="roster-notes"><h3>AI performance notes</h3><div id="roster-note-text">' +
            notesHtml(cache) +
            '</div>' +
            (s?.recent?.length
              ? '<button class="primary" id="roster-notes">' +
                (cache ? 'Refresh notes' : 'Generate notes') +
                '</button>'
              : '') +
            '</section>'
          : '') +
        '<p id="roster-status" role="status"></p>';
      screen(data.student.name, body);
      $('roster-back').onclick = showAdmin;
      $('roster-reload').onclick = () => detail(studentId);
      if (canSetLevel && setting)
        connectLevelEditor(
          studentId,
          s,
          setting,
          () => currentView(view, token, id),
          () => {
            if (own && validSession(token, id)) void onEnrollmentChange();
          }
        );
      if ($('roster-history'))
        $('roster-history').onclick = () => {
          if (!currentView(view, token, id)) return;
          onOpenHistory({
            studentId,
            studentName: data.student.name,
            source: own ? null : instructorHistorySource(studentId, s?.recent),
          });
        };
      if (link) {
        const box = $('roster-invite-url');
        box.value = link;
        $('roster-copy').onclick = async () => {
          try {
            await navigator.clipboard.writeText(box.value);
            toast('Invitation link copied.');
          } catch {
            box.focus();
            box.select();
            toast('Select and copy the invitation link.');
          }
        };
      }
      if (s && $('roster-trends')) renderTrends($('roster-trends'), s);
      if ($('roster-notes'))
        $('roster-notes').onclick = async () => {
          const button = $('roster-notes'),
            status = $('roster-status');
          button.disabled = true;
          status.textContent = 'Writing notes from recent reviews…';
          try {
            const notes = await refreshNotes(studentId, s);
            if (currentView(view, token, id)) {
              $('roster-note-text').innerHTML = notesHtml(notes);
              button.textContent = 'Refresh notes';
              status.textContent = 'Notes saved in your instructor account.';
            }
          } catch (error) {
            if (currentView(view, token, id))
              status.textContent = message(error, 'Notes could not be generated. Try again.');
          } finally {
            button.disabled = false;
          }
        };
    } catch (error) {
      if (currentView(view, token, id)) {
        screen(
          'Student record',
          '<p role="alert">' +
            esc(message(error, 'The student record could not be loaded.')) +
            '</p><button class="outline-btn" id="roster-back">All students</button>'
        );
        $('roster-back').onclick = showAdmin;
      }
    }
  }
  function manageEnrollment() {
    if (!enrolled || !account) return;
    const id = account,
      token = session;
    showDialog(
      'Student account',
      'Instructor sharing',
      '<div class="enrollment-view"><p>' +
        (enrolled.handle
          ? enrolled.historyEnabled
            ? 'Your instructor can browse your saved worksheets, answers and step discussions. Stopping sharing ends their access to your shared history and progress.'
            : 'Your instructor can read your progress summary. To let them open past and future worksheets, including your handwriting, submitted answers and step discussions, share your problem history below.'
          : 'This connection is incomplete. Reopen the invitation to finish, or stop sharing to release it.') +
        '</p>' +
        (enrolled.handle
          ? '<p>Stopping sharing also returns your highest practice level to your quiz placement.</p>'
          : '') +
        '<p id="enroll-status" role="status"></p><div class="dialog-actions">' +
        (enrolled.handle && !enrolled.historyEnabled
          ? '<button id="share-history" class="primary">Share problem history</button>'
          : '') +
        '<button id="roster-stop" class="outline-btn">Stop sharing</button>' +
        '<button id="roster-keep" class="outline-btn">Keep sharing</button></div></div>'
    );
    $('roster-keep').onclick = () => $('dialog').close();
    if ($('share-history'))
      $('share-history').onclick = async () => {
        const button = $('share-history');
        button.disabled = true;
        try {
          const connection = await enableHistorySharing(id);
          if (!validSession(token, id)) return;
          enrolled = connection;
          void publish();
          void publishHistory();
          manageEnrollment();
          toast('Problem history sharing enabled.');
        } catch (error) {
          if (!validSession(token, id)) return;
          $('enroll-status').textContent = message(error, 'Problem history could not be shared.');
          button.disabled = false;
        }
      };
    $('roster-stop').onclick = async () => {
      const button = $('roster-stop'),
        status = $('enroll-status');
      button.disabled = true;
      try {
        await stopSharing(id);
        if (!validSession(token, id)) return;
        enrolled = null;
        void onEnrollmentChange('stopped');
        $('dialog').close();
        toast('Instructor sharing stopped.');
      } catch (error) {
        status.textContent = message(error, 'Sharing could not be stopped. Try again.');
        button.disabled = false;
      }
    };
  }
  return {
    onLogin,
    publish,
    publishHistory,
    settled: () => Promise.allSettled([publication, historyPublication]),
    showAdmin,
    acceptInvite,
    hasInvite,
    isOwner: () => verifiedOwner,
    isEnrolled: () => Boolean(enrolled),
    manageEnrollment,
  };
}
