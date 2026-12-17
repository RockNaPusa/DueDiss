import { useEffect, useMemo, useRef, useState } from 'react';
import { apiClient, TOKEN_KEY } from './api';
import AuthScreen from './AuthScreen';
import flashbangCat from './assets/flashbang-cat.jpg';
import aiLogo from './assets/ai.png';
import './App.css';

const DESCRIPTION_MAX_CHARS = 500;
const SUBTITLE_MAX_CHARS = 120;

const XP_BY_PRIORITY = {
  Low: 20,
  Medium: 50,
  High: 100,
};

const PRIORITY_RANK = {
  High: 0,
  Medium: 1,
  Low: 2,
};

const BADGE_DEFINITIONS = [
  {
    id: 'FIRST_BLOOD',
    name: 'First Blood',
    type: 'win',
    description: 'Complete 1 task on time',
    check: (s) => s.tasksOnTime >= 1,
  },
  {
    id: 'ON_A_ROLL',
    name: 'On a Roll',
    type: 'win',
    description: 'Reach a 5-task Win Streak',
    check: (s) => s.winStreak >= 5,
  },
  {
    id: 'UNSTOPPABLE',
    name: 'Unstoppable',
    type: 'win',
    description: 'Complete 15 total tasks on time',
    check: (s) => s.tasksOnTime >= 15,
  },
  {
    id: 'PROFESSIONAL_PROCRASTINATOR',
    name: 'Professional Procrastinator',
    type: 'shame',
    description: 'Accumulate 3 overdue tasks',
    check: (s) => s.totalOverdue >= 3,
  },
  {
    id: 'DEADLINE_DODGER',
    name: 'Deadline Dodger',
    type: 'shame',
    description: 'Accumulate 10 overdue tasks',
    check: (s) => s.totalOverdue >= 10,
  },
  {
    id: 'CERTIFIED_CLOWN',
    name: 'Certified Clown',
    type: 'shame',
    description: 'Reach a 5-task Lose Streak',
    check: (s) => s.loseStreak >= 5,
  },
];

function normalizeTask(raw) {
  const id = raw._id || raw.id;
  return {
    id,
    title: raw.title || '',
    subtitle: raw.subtitle || '',
    description: raw.description || '',
    deadline: raw.deadline,
    priority: raw.priority || 'Low',
    status: raw.status || 'pending',
    isOverdue: Boolean(raw.isOverdue),
    completedLate: Boolean(raw.completedLate),
    lateConfession: Boolean(raw.lateConfession || raw.verifiedLate),
    farmFlagged: Boolean(raw.farmFlagged),
    xpEarned: Number(raw.xpEarned ?? raw.xpValue ?? 0),
    memeUrl: raw.memeUrl || '',
    sharedWith: Array.isArray(raw.sharedWith)
      ? raw.sharedWith.map((f) => String(f?._id || f))
      : [],
    owner: raw.user && typeof raw.user === 'object' ? raw.user : null,
  };
}

function classifyGroup(task, nowMs = Date.now()) {
  const dueMs = new Date(task.deadline).getTime();
  if (task.status === 'pending' && (task.isOverdue || dueMs < nowMs)) {
    return 'overdue';
  }
  const dueDate = new Date(dueMs);
  const nowDate = new Date(nowMs);
  const isToday =
    dueDate.getUTCFullYear() === nowDate.getUTCFullYear() &&
    dueDate.getUTCMonth() === nowDate.getUTCMonth() &&
    dueDate.getUTCDate() === nowDate.getUTCDate();

  return isToday ? 'today' : 'upcoming';
}

function formatDateTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'No deadline set';
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function toLocalInputValue(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function deriveRisk(overdueCount) {
  if (overdueCount <= 0) return 'Mild';
  if (overdueCount <= 2) return 'Medium';
  return 'Savage';
}

function evaluateSuspiciousXp({ title, subtitle, description, deadlineIso, priority }) {
  if (priority !== 'High') return { suspicious: false, reason: '' };

  const cleanTitle = title.trim().toLowerCase();
  const wordCount = cleanTitle.split(/\s+/).filter(Boolean).length;
  const trivialPhrases = [
    'test',
    'hi',
    'hello',
    'drink water',
    'sleep',
    'eat',
    'wake up',
    'open app',
    'check phone',
    'stretch',
    'breathe',
  ];
  const looksTrivial =
    trivialPhrases.some((phrase) => cleanTitle === phrase || cleanTitle.startsWith(`${phrase} `)) ||
    (wordCount <= 2 && !subtitle.trim() && !description.trim());

  const hoursUntilDue = (new Date(deadlineIso).getTime() - Date.now()) / (1000 * 60 * 60);
  const farFuture = hoursUntilDue > 72;

  if (looksTrivial) {
    return {
      suspicious: true,
      reason: `Assigned High XP (100 XP) to a minimal task ("${title.trim()}") with little or no context.`,
    };
  }
  if (farFuture) {
    return {
      suspicious: true,
      reason: `Assigned High XP (100 XP) to a task due ${Math.round(hoursUntilDue)} hours in the future.`,
    };
  }
  return { suspicious: false, reason: '' };
}

// True while the screen is tablet-sized or smaller, so the sidebar becomes a drawer.
function useIsCompact(query = '(max-width: 1024px)') {
  const [compact, setCompact] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (e) => setCompact(e.matches);
    mq.addEventListener('change', onChange);
    setCompact(mq.matches);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);

  return compact;
}

function useTypewriter(text, speed = 15) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    setCount(0);
    if (!text) return undefined;
    const timer = setInterval(() => {
      setCount((prev) => {
        if (prev >= text.length) {
          clearInterval(timer);
          return prev;
        }
        return prev + 1;
      });
    }, speed);
    return () => clearInterval(timer);
  }, [text, speed]);

  return text.slice(0, count);
}

function PriorityPill({ priority }) {
  const variantClass =
    priority === 'High'
      ? 'priority-badge is-high'
      : priority === 'Medium'
      ? 'priority-badge is-medium'
      : 'priority-badge is-low';

  return (
    <span className={variantClass}>
      <span className="priority-dot" />
      {priority}
    </span>
  );
}

function TaskCard({ task, onOpenDetail, onToggleComplete }) {
  const isLate = task.status === 'pending' && task.isOverdue;
  const xpPreview = isLate
    ? Math.floor(XP_BY_PRIORITY[task.priority] / 2)
    : XP_BY_PRIORITY[task.priority];

  return (
    <li
      className={`task-row-card ${task.status === 'completed' ? 'is-completed' : ''} ${
        isLate ? 'is-overdue' : ''
      }`}
      onClick={() => onOpenDetail(task)}
    >
      <button
        type="button"
        className={`task-checkbox ${task.status === 'completed' ? 'is-checked' : ''} ${
          isLate ? 'is-late-box' : ''
        }`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleComplete(task);
        }}
        aria-label={task.status === 'completed' ? 'Completed task' : 'Complete task'}
      >
        {task.status === 'completed' && <span className="check-mark">✓</span>}
      </button>

      <div className="task-main-col">
        <div className="task-heading-line">
          <h3 className={`task-name ${task.status === 'completed' ? 'is-struck' : ''}`}>
            {task.title}
          </h3>

          {isLate && (
            <span className="late-tag">
              LATE
            </span>
          )}

          {task.lateConfession && (
            <span className="verified-late-tag">Verified Late</span>
          )}

          {task.farmFlagged && (
            <span className="farmed-tag" title="Completed under 60 seconds: 0 XP">
              FARMED
            </span>
          )}

          {task.sharedWith.length > 0 && (
            <span className="shared-tag" title="Shared with friends">
              Shared · {task.sharedWith.length}
            </span>
          )}
        </div>

        {task.subtitle && <p className="task-subtitle-line">{task.subtitle}</p>}

        <div className="task-time-line">
          <span>{formatDateTime(task.deadline)}</span>
          {isLate && <span className="half-xp-tag">· Half XP penalty</span>}
        </div>
      </div>

      <div className="task-side-col">
        <PriorityPill priority={task.priority} />
        <span className="xp-reward-tag">+{xpPreview} XP</span>
      </div>
    </li>
  );
}

function TaskDetailModal({ task, onClose, onSaveEdit, onDeleteTask }) {
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [deadlineLocal, setDeadlineLocal] = useState('');
  const [editError, setEditError] = useState('');

  useEffect(() => {
    if (task) {
      setIsEditing(false);
      setTitle(task.title || '');
      setSubtitle(task.subtitle || '');
      setDescription(task.description || '');
      setPriority(task.priority || 'Medium');
      setDeadlineLocal(toLocalInputValue(task.deadline));
      setEditError('');
    }
  }, [task]);

  if (!task) return null;

  const isLate = task.status === 'pending' && task.isOverdue;
  const xpAmount =
    task.status === 'completed'
      ? task.xpEarned
      : isLate
      ? Math.floor(XP_BY_PRIORITY[task.priority] / 2)
      : XP_BY_PRIORITY[task.priority];

  const handleSave = (e) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setEditError('Task title cannot be empty.');
      return;
    }

    let nextDeadlineIso = task.deadline;
    if (task.status === 'pending' && !task.isOverdue) {
      const parsed = new Date(deadlineLocal);
      if (!deadlineLocal || Number.isNaN(parsed.getTime())) {
        setEditError('Please choose a valid deadline.');
        return;
      }
      nextDeadlineIso = parsed.toISOString();
    }

    onSaveEdit(task.id, {
      title: cleanTitle,
      subtitle: subtitle.trim().slice(0, SUBTITLE_MAX_CHARS),
      description: description.trim().slice(0, DESCRIPTION_MAX_CHARS),
      priority,
      deadline: nextDeadlineIso,
    });
    setIsEditing(false);
  };

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-detail-heading"
      onClick={onClose}
    >
      <div className="modal-box detail-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-top">
          <div className="detail-top-badges">
            <span className="detail-kicker">
              {task.status === 'completed' ? 'Completed Task' : 'Active Task'}
            </span>
            <PriorityPill priority={task.priority} />
            {isLate && (
              <span className="late-tag">
                LATE
              </span>
            )}
            {task.lateConfession && (
              <span className="verified-late-tag">Verified Late</span>
            )}
          </div>

          <button
            type="button"
            className="card-icon-btn"
            onClick={onClose}
            aria-label="Close task modal"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        {!isEditing ? (
          <>
            <div className="detail-stack">
              <div className="detail-section-card">
                <span className="detail-box-label">Title</span>
                <h2 id="task-detail-heading" className="detail-title-text">
                  {task.title}
                </h2>
              </div>

              <div className="detail-section-card">
                <span className="detail-box-label">Subtitle (Optional)</span>
                <p className="detail-paragraph">
                  {task.subtitle?.trim() ? task.subtitle : 'No subtitle added.'}
                </p>
              </div>

              <div className="detail-section-card">
                <span className="detail-box-label">Description (Optional)</span>
                <div className="detail-description-scroll">
                  <p className="detail-paragraph">
                    {task.description?.trim() ? task.description : 'No description added.'}
                  </p>
                </div>
              </div>

              <div className="detail-meta-strip">
                <span className="detail-deadline-chip">
                  {formatDateTime(task.deadline)}
                </span>
                <span className="xp-reward-tag">+{xpAmount} XP</span>
              </div>
            </div>

            <div className="detail-footer-actions">
              <div className="detail-destructive-group">
                {task.status === 'pending' && (
                  <button
                    type="button"
                    className="btn-detail-edit"
                    onClick={() => setIsEditing(true)}
                  >
                    <span>Edit Task</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn-detail-delete"
                  onClick={() => onDeleteTask(task.id)}
                >
                  <span>Delete</span>
                </button>
              </div>

              <button type="button" className="btn-neon-confirm" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSave} className="modal-form-grid">
            <label className="input-group">
              <span>Task Title</span>
              <input
                type="text"
                className="text-control"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
              />
            </label>

            <label className="input-group">
              <div className="label-row">
                <span>Subtitle (Optional)</span>
                <span className="char-counter">
                  {subtitle.length}/{SUBTITLE_MAX_CHARS}
                </span>
              </div>
              <input
                type="text"
                className="text-control"
                maxLength={SUBTITLE_MAX_CHARS}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
              />
            </label>

            <label className="input-group">
              <div className="label-row">
                <span>Description (Optional)</span>
                <span className="char-counter">
                  {description.length}/{DESCRIPTION_MAX_CHARS}
                </span>
              </div>
              <textarea
                rows={4}
                className="textarea-control"
                maxLength={DESCRIPTION_MAX_CHARS}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>

            <div className="two-col-inputs">
              <label className="input-group">
                <span>Deadline</span>
                <input
                  type="datetime-local"
                  className="text-control"
                  value={deadlineLocal}
                  disabled={task.isOverdue}
                  onChange={(e) => setDeadlineLocal(e.target.value)}
                />
              </label>

              <label className="input-group">
                <span>Priority</span>
                <select
                  className="select-control"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="Low">Low (+20 XP)</option>
                  <option value="Medium">Medium (+50 XP)</option>
                  <option value="High">High (+100 XP)</option>
                </select>
              </label>
            </div>

            {editError && <p className="modal-error">{editError}</p>}

            <div className="modal-actions">
              <button
                type="button"
                className="btn-cancel-subtle"
                onClick={() => setIsEditing(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-neon-confirm">
                Save Changes
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function AddTaskModal({ isOpen, onClose, onSubmitTask, friends }) {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadlineLocal, setDeadlineLocal] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [errorMsg, setErrorMsg] = useState('');
  const [sharedWith, setSharedWith] = useState([]);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
      setSharedWith([]);
      const twoHoursAhead = new Date(Date.now() + 2 * 60 * 60 * 1000);
      setDeadlineLocal(toLocalInputValue(twoHoursAhead.toISOString()));
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCreate = (e) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg('Please enter what you are avoiding.');
      return;
    }

    const parsed = new Date(deadlineLocal);
    if (!deadlineLocal || Number.isNaN(parsed.getTime())) {
      setErrorMsg('Please choose a valid deadline.');
      return;
    }

    onSubmitTask({
      title: cleanTitle,
      subtitle: subtitle.trim().slice(0, SUBTITLE_MAX_CHARS),
      description: description.trim().slice(0, DESCRIPTION_MAX_CHARS),
      deadline: parsed.toISOString(),
      priority,
      sharedWith,
    });

    setTitle('');
    setSubtitle('');
    setDescription('');
    setPriority('Medium');
    setErrorMsg('');
    onClose();
  };

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-task-heading"
      onClick={onClose}
    >
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-top">
          <h2 id="add-task-heading">Add Task</h2>
          <button
            type="button"
            className="card-icon-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <form onSubmit={handleCreate} className="modal-form-grid">
          <label className="input-group">
            <span>Task Title</span>
            <input
              type="text"
              className="text-control"
              placeholder="what are you avoiding?"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </label>

          <label className="input-group">
            <div className="label-row">
              <span>Subtitle (Optional)</span>
              <span className="char-counter">
                {subtitle.length}/{SUBTITLE_MAX_CHARS}
              </span>
            </div>
            <input
              type="text"
              className="text-control"
              placeholder="Short one-line context (optional)"
              maxLength={SUBTITLE_MAX_CHARS}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
            />
          </label>

          <label className="input-group">
            <div className="label-row">
              <span>Description (Optional)</span>
              <span className="char-counter">
                {description.length}/{DESCRIPTION_MAX_CHARS}
              </span>
            </div>
            <textarea
              rows={4}
              className="textarea-control"
              placeholder="Details, steps, or notes (optional, up to 500 chars)"
              maxLength={DESCRIPTION_MAX_CHARS}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="two-col-inputs">
            <label className="input-group">
              <span>Deadline</span>
              <input
                type="datetime-local"
                className="text-control"
                value={deadlineLocal}
                onChange={(e) => setDeadlineLocal(e.target.value)}
              />
            </label>

            <label className="input-group">
              <span>Priority</span>
              <select
                className="select-control"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="Low">Low (+20 XP)</option>
                <option value="Medium">Medium (+50 XP)</option>
                <option value="High">High (+100 XP)</option>
              </select>
            </label>
          </div>

          <div className="input-group">
            <span>Share with friends (Optional)</span>
            <ShareWithPicker friends={friends} value={sharedWith} onChange={setSharedWith} />
          </div>

          {errorMsg && <p className="modal-error">{errorMsg}</p>}

          <div className="modal-actions">
            <button type="button" className="btn-cancel-subtle" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-neon-confirm">
              <span>Add Task</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CheatWarningModal({ warning, onDismiss }) {
  if (!warning) return null;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cheat-warning-title"
      onClick={onDismiss}
    >
      <div className="modal-box cheat-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-top">
          <span className="cheat-badge">
            AI Integrity Check
          </span>
          <button
            type="button"
            className="card-icon-btn"
            onClick={onDismiss}
            aria-label="Close warning"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <h2 id="cheat-warning-title" className="cheat-heading">
          Suspicious XP Claim Detected
        </h2>
        <p className="cheat-copy">{warning.reason}</p>
        <p className="cheat-subcopy">
          Flags recorded: <strong>{warning.cheatCount}</strong>. Repeated flags are called out inside{' '}
          <code>roaster.ai</code>.
        </p>

        <div className="modal-actions">
          <button type="button" className="btn-neon-confirm" onClick={onDismiss}>
            Understood
          </button>
        </div>
      </div>
    </div>
  );
}

function VictoryMemePanel({ victoryState, completedCount }) {
  const confetti = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        left: `${(i * 31) % 95}%`,
        delay: `${(i * 0.16) % 1.3}s`,
        color: i % 3 === 0 ? '#00ff66' : i % 3 === 1 ? '#ff2a54' : '#ffc53d',
      })),
    []
  );

  return (
    <div className="victory-section">
      <div className="victory-top">
        <span className="victory-heading">
          Victory Meme
        </span>
        <span className="victory-count">{completedCount} completed</span>
      </div>

      <div className={`victory-box ${victoryState ? 'active' : ''}`}>
        {victoryState ? (
          <>
            {confetti.map((bit, idx) => (
              <span
                key={idx}
                className="confetti-particle"
                style={{
                  left: bit.left,
                  animationDelay: bit.delay,
                  backgroundColor: bit.color,
                }}
              />
            ))}
            <div className="victory-headline">
              <span>+{victoryState.xpEarned} XP — Task Cleared!</span>
            </div>
            <p className="victory-caption">
              {victoryState.late
                ? 'Completed after deadline (half XP). Active for 5s.'
                : 'Completed on time. Active for 5 seconds.'}
            </p>
          </>
        ) : (
          <p className="victory-placeholder">
            Complete a task to trigger a 5s celebration meme.
          </p>
        )}
      </div>
    </div>
  );
}

// ---------- Helpers for profile, friends and calendar ----------

function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Crop to a square and shrink to 256px so the photo is small and loads fast
async function resizeImage(file, size = 256) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('That file is not an image'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const side = Math.min(img.width, img.height);
    canvas
      .getContext('2d')
      .drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Uses Cloudinary when the keys are in frontend/.env, otherwise keeps the small image inline
async function uploadAvatar(file) {
  const dataUrl = await resizeImage(file);
  const cloud = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const preset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
  if (!cloud || !preset) return dataUrl;

  const form = new FormData();
  form.append('file', dataUrl);
  form.append('upload_preset', preset);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) return dataUrl;
  const data = await res.json();
  return data.secure_url || dataUrl;
}

function Avatar({ url, name, size = 36 }) {
  const initials = (name || '?').trim().slice(0, 2).toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {url ? <img src={url} alt={name ? `${name}'s profile picture` : 'Profile picture'} /> : initials}
    </span>
  );
}

function ProfileMenu({ user, avatarUrl, level, onChangeAvatar, onOpenSettings, onLogout }) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const wrapRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setUploading(true);
    try {
      await onChangeAvatar(file);
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const name = user?.username || 'You';

  return (
    <div className="profile-menu" ref={wrapRef}>
      <button
        type="button"
        className={`profile-trigger ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar url={avatarUrl} name={name} size={32} />
      </button>

      {open && (
        <div className="profile-dropdown" role="menu">
          <div className="profile-dropdown-head">
            <button
              type="button"
              className="avatar-edit"
              onClick={() => fileRef.current?.click()}
              title="Change profile picture"
              disabled={uploading}
            >
              <Avatar url={avatarUrl} name={name} size={56} />
              <span className="avatar-edit-overlay">Edit</span>
            </button>
            <div className="profile-dropdown-id">
              <strong>{name}</strong>
              <span>{user?.email}</span>
              <span className="profile-level">LVL {level}</span>
            </div>
          </div>

          {error && <p className="profile-error">{error}</p>}

          <button
            type="button"
            className="profile-item"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? 'Uploading...' : 'Change profile picture'}
          </button>
          <button
            type="button"
            className="profile-item"
            onClick={() => {
              setOpen(false);
              onOpenSettings();
            }}
          >
            Settings
          </button>
          <button type="button" className="profile-item is-danger" onClick={onLogout}>
            Log out
          </button>

          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={handleFile} />
        </div>
      )}
    </div>
  );
}

const SIDEBAR_ITEMS = [
  { id: 'Dashboard', abbr: 'Da' },
  { id: 'Calendar', abbr: 'Ca' },
  { id: 'Friends', abbr: 'Fr' },
  { id: 'Leaderboard', abbr: 'Lb' },
  { id: 'Hall of Fame', abbr: 'HF' },
  { id: 'Hall of Shame', abbr: 'HS' },
  { id: 'Badges & Stats', abbr: 'Bs' },
];

function Sidebar({
  collapsed,
  drawerOpen,
  onCloseDrawer,
  activeTab,
  onSelect,
  counts,
  level,
  xp,
  xpTarget,
  xpProgressPct,
  winStreak,
  loseStreak,
}) {
  return (
    <aside
      className={`side-nav ${collapsed ? 'is-collapsed' : ''} ${drawerOpen ? 'is-drawer-open' : ''}`}
      aria-label="Main navigation"
    >
      <button type="button" className="drawer-close" onClick={onCloseDrawer}>
        Close menu
      </button>

      <nav className="side-nav-list">
        {SIDEBAR_ITEMS.map(({ id, abbr }) => (
          <button
            key={id}
            type="button"
            className={`side-nav-item ${activeTab === id ? 'active' : ''} ${
              id === 'Hall of Shame' ? 'is-shame' : ''
            }`}
            onClick={() => onSelect(id)}
            title={collapsed ? id : undefined}
            aria-label={id}
          >
            <span className="side-nav-abbr" aria-hidden="true">{abbr}</span>
            <span className="side-nav-label">{id}</span>
            {counts[id] > 0 && <span className="side-nav-count">{counts[id]}</span>}
          </button>
        ))}
      </nav>

      {collapsed ? (
        <div className="side-level-mini" title={`LVL ${level} · ${xp} / ${xpTarget} XP`}>
          <span>{level}</span>
          <div className="xp-bar-bg">
            <div className="xp-bar-fill" style={{ width: `${xpProgressPct}%` }} />
          </div>
        </div>
      ) : (
      <div className="side-level-card">
        <div className="xp-top-row">
          <span className="xp-level-text">LVL {level}</span>
          <span className="xp-fraction-text">
            {xp} / {xpTarget} XP
          </span>
        </div>
        <div className="xp-bar-bg">
          <div className="xp-bar-fill" style={{ width: `${xpProgressPct}%` }} />
        </div>
        <div className="side-streaks">
          <span>
            {winStreak} win
          </span>
          <span className="is-hot">
            {loseStreak} lose
          </span>
        </div>
      </div>
      )}
    </aside>
  );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PLAN_STORAGE_KEY = 'duediss-ai-plan';

function readSavedPlan() {
  try {
    const saved = JSON.parse(localStorage.getItem(PLAN_STORAGE_KEY) || 'null');
    return saved && Array.isArray(saved.sessions) ? saved : { sessions: [], source: '', suggestions: [] };
  } catch {
    return { sessions: [], source: '', suggestions: [] };
  }
}

// Plain words for who made the plan
function planSourceText(plan) {
  if (plan.source === 'local') {
    return plan.reason === 'no-keys'
      ? 'Made by the offline planner (no AI key on the server)'
      : 'Made by the offline planner (AI was busy, so we used the backup)';
  }
  const who = plan.label || plan.source;
  const bits = [`Made by ${who}`];
  if (plan.cached) bits.push('nothing changed, so we kept your last plan');
  if (plan.repaired) bits.push(`${plan.repaired} fixed by the offline planner`);
  return bits.join(' · ');
}

function CalendarView({ tasks, onOpenTask }) {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(() => dayKey(new Date()));
  const [plan, setPlan] = useState(readSavedPlan);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState('');

  const todayKey = dayKey(new Date());
  const taskById = useMemo(() => new Map(tasks.map((t) => [String(t.id), t])), [tasks]);

  // Only keep planned sessions for tasks that are still pending
  const sessions = useMemo(
    () => plan.sessions.filter((s) => taskById.get(String(s.taskId))?.status === 'pending'),
    [plan, taskById]
  );

  const dueByDay = useMemo(() => {
    const map = {};
    tasks.forEach((t) => {
      const k = dayKey(t.deadline);
      (map[k] = map[k] || []).push(t);
    });
    return map;
  }, [tasks]);

  const sessionsByDay = useMemo(() => {
    const map = {};
    sessions.forEach((s) => {
      (map[s.date] = map[s.date] || []).push(s);
    });
    return map;
  }, [sessions]);

  const cells = useMemo(() => {
    const start = new Date(cursor);
    start.setDate(1 - start.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return { key: dayKey(d), day: d.getDate(), inMonth: d.getMonth() === cursor.getMonth() };
    });
  }, [cursor]);

  const moveMonth = (delta) => setCursor((c) => new Date(c.getFullYear(), c.getMonth() + delta, 1));

  const handlePlan = async () => {
    setPlanning(true);
    setPlanError('');
    try {
      const { data } = await apiClient.post('/ai/plan', { tzOffset: new Date().getTimezoneOffset() });
      const next = {
        sessions: data.sessions || [],
        source: data.source || '',
        label: data.label || '',
        reason: data.reason || '',
        cached: Boolean(data.cached),
        repaired: data.repaired || 0,
        suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
        at: new Date().toISOString(),
      };
      setPlan(next);
      try {
        localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // storage full or blocked: the plan still shows until refresh
      }
      if (next.sessions[0]) {
        setSelectedDay(next.sessions[0].date);
        const [y, m] = next.sessions[0].date.split('-').map(Number);
        setCursor(new Date(y, m - 1, 1));
      }
      if (data.source === 'none') setPlanError('No pending tasks to plan. Add some first.');
    } catch (err) {
      setPlanError(
        err?.response?.data?.message ||
          'Could not reach the server. Your last plan is still shown. Try again in a moment.'
      );
    } finally {
      setPlanning(false);
    }
  };

  const dayDue = dueByDay[selectedDay] || [];
  const daySessions = sessionsByDay[selectedDay] || [];
  const selectedLabel = new Date(`${selectedDay}T00:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const statusOf = (t) =>
    t.status === 'completed'
      ? 'is-done'
      : t.isOverdue || new Date(t.deadline).getTime() < Date.now()
      ? 'is-late'
      : `is-${t.priority.toLowerCase()}`;

  return (
    <section className="panel-surface calendar-panel">
      <div className="calendar-head">
        <div>
          <h2 className="panel-title">Calendar</h2>
          <p className="panel-subtitle">Deadlines, plus work sessions planned by the AI organizer.</p>
        </div>
        <button type="button" className="btn-ai-plan" onClick={handlePlan} disabled={planning}>
          {planning ? 'Planning...' : sessions.length ? 'Re-plan my week' : 'Plan my week'}
        </button>
      </div>

      {planError && <div className="calendar-ai-note is-bad">{planError}</div>}
      {!planError && plan.source && plan.source !== 'none' && (
        <div className={`calendar-plan-box ${plan.source === 'local' ? 'is-offline' : ''}`}>
          <div className="calendar-plan-head">
            <strong>
              {sessions.length} work session{sessions.length === 1 ? '' : 's'} planned
            </strong>
            <span className="calendar-plan-source">{planSourceText(plan)}</span>
          </div>
          {plan.suggestions?.length > 0 && (
            <ul className="calendar-tips">
              {plan.suggestions.map((tip, i) => (
                <li key={i}>{tip}</li>
              ))}
            </ul>
          )}
          {plan.source === 'local' && (
            <p className="calendar-plan-rules">
              Offline rules: overdue first · High = 2 sessions starting 2 days early · Medium = 1 hour, 1 day early · Low = 30 min on the due day · max 4 a day.
            </p>
          )}
        </div>
      )}

      <div className="calendar-toolbar">
        <button type="button" className="card-icon-btn" onClick={() => moveMonth(-1)} aria-label="Previous month">
          ‹
        </button>
        <strong className="calendar-month">
          {cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </strong>
        <button type="button" className="card-icon-btn" onClick={() => moveMonth(1)} aria-label="Next month">
          ›
        </button>
        <button
          type="button"
          className="calendar-today-btn"
          onClick={() => {
            const d = new Date();
            setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
            setSelectedDay(todayKey);
          }}
        >
          Today
        </button>
        <div className="calendar-legend">
          <span><i className="legend-dot is-due" /> Deadline</span>
          <span><i className="legend-dot is-plan" /> AI session</span>
        </div>
      </div>

      <div className="calendar-scroll">
      <div className="calendar-grid">
        {WEEKDAYS.map((w) => (
          <div key={w} className="calendar-weekday">{w}</div>
        ))}
        {cells.map((c) => {
          const due = dueByDay[c.key] || [];
          const planned = sessionsByDay[c.key] || [];
          const items = [
            ...planned.map((s) => ({ kind: 'plan', id: `p-${s.taskId}-${s.date}-${s.start}`, label: `${s.start} ${s.title}` })),
            ...due.map((t) => ({ kind: 'due', id: `d-${t.id}`, label: t.title, cls: statusOf(t) })),
          ];
          return (
            <button
              key={c.key}
              type="button"
              className={`calendar-cell ${c.inMonth ? '' : 'is-faded'} ${c.key === todayKey ? 'is-today' : ''} ${
                c.key === selectedDay ? 'is-selected' : ''
              }`}
              onClick={() => setSelectedDay(c.key)}
            >
              <span className="calendar-day-num">{c.day}</span>
              {items.slice(0, 3).map((it) => (
                <span key={it.id} className={`calendar-chip ${it.kind === 'plan' ? 'is-plan' : it.cls}`}>
                  {it.label}
                </span>
              ))}
              {items.length > 3 && <span className="calendar-more">+{items.length - 3} more</span>}
            </button>
          );
        })}
      </div>
      </div>

      <div className="calendar-agenda">
        <h3 className="badges-subheading">{selectedLabel}</h3>
        {daySessions.length === 0 && dayDue.length === 0 && (
          <div className="empty-box">Nothing on this day.</div>
        )}
        {daySessions.map((s) => {
          const task = taskById.get(String(s.taskId));
          return (
            <button
              key={`${s.taskId}-${s.date}-${s.start}`}
              type="button"
              className="agenda-row is-plan"
              onClick={() => task && onOpenTask(task)}
            >
              <span className="agenda-time">{s.start}</span>
              <span className="agenda-main">
                <strong>Work on: {s.title}{s.part ? ` (part ${s.part})` : ''}</strong>
                <span>{s.minutes} min{s.tip ? ` · ${s.tip}` : ''}</span>
              </span>
            </button>
          );
        })}
        {dayDue.map((t) => (
          <button key={t.id} type="button" className={`agenda-row ${statusOf(t)}`} onClick={() => onOpenTask(t)}>
            <span className="agenda-time">
              {new Date(t.deadline).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
            <span className="agenda-main">
              <strong>Due: {t.title}</strong>
              <span>
                {t.priority} priority · {t.status === 'completed' ? 'Done' : statusOf(t) === 'is-late' ? 'Overdue' : 'Pending'}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function FriendsView({
  friends,
  incoming,
  outgoing,
  sharedTasks,
  myTasks,
  mySharingOn,
  onSendRequest,
  onAccept,
  onDecline,
  onRemoveFriend,
  onOpenSettings,
}) {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(null);

  const handleAdd = async (e) => {
    e.preventDefault();
    const clean = email.trim();
    if (!clean) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setMessage({ ok: false, text: "That doesn't look like a Gmail address." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await onSendRequest(clean);
      setMessage({
        ok: true,
        text:
          result.status === 'friends'
            ? `${result.friend.username} had already asked you, so you are now friends.`
            : `Request sent to ${result.friend.username}. They have to accept it first.`,
      });
      setEmail('');
    } catch (err) {
      setMessage({ ok: false, text: err?.response?.data?.message || 'Could not send the request.' });
    } finally {
      setBusy(false);
    }
  };

  const sharingCount = myTasks.filter((t) => t.sharedWith.length > 0).length;

  return (
    <section className="panel-surface">
      <h2 className="panel-title">Friends</h2>
      <p className="panel-subtitle">
        Add a friend with their Gmail. Once they accept, you can add each other to tasks. You are sharing{' '}
        {sharingCount} task{sharingCount === 1 ? '' : 's'}.
      </p>

      {!mySharingOn && (
        <div className="friend-notice">
          Task sharing is off for you, so friends cannot add you to their tasks.{' '}
          <button type="button" className="link-btn" onClick={onOpenSettings}>
            Change in Settings
          </button>
        </div>
      )}

      <form className="friend-add-row" onSubmit={handleAdd}>
        <input
          type="email"
          className="text-control"
          placeholder="friend@gmail.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="off"
        />
        <button type="submit" className="btn-neon-confirm" disabled={busy}>
          {busy ? 'Sending...' : 'Send request'}
        </button>
      </form>
      {message && <p className={`friend-msg ${message.ok ? 'is-ok' : 'is-bad'}`}>{message.text}</p>}

      {incoming.length > 0 && (
        <>
          <h3 className="badges-subheading">Requests for you ({incoming.length})</h3>
          <ul className="friend-list">
            {incoming.map((f) => (
              <li key={f.id} className="friend-row is-request">
                <Avatar url={f.avatarUrl} name={f.username} size={36} />
                <div className="friend-info">
                  <strong>{f.username}</strong>
                  <span>LVL {f.level} · wants to be friends</span>
                </div>
                <div className="friend-actions">
                  <button type="button" className="btn-small is-yes" onClick={() => onAccept(f.id)}>
                    Accept
                  </button>
                  <button type="button" className="btn-small" onClick={() => onDecline(f.id)}>
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="badges-subheading">Your friends ({friends.length})</h3>
      {friends.length === 0 ? (
        <div className="empty-box">No friends yet. Send a request to their Gmail.</div>
      ) : (
        <ul className="friend-list">
          {friends.map((f) => (
            <li key={f.id} className="friend-row">
              <Avatar url={f.avatarUrl} name={f.username} size={36} />
              <div className="friend-info">
                <strong>{f.username}</strong>
                <span>
                  LVL {f.level} · {f.winStreak} win streak
                  {f.allowTaskSharing ? '' : ' · not taking shared tasks'}
                </span>
              </div>
              {confirmRemove === f.id ? (
                <div className="friend-actions">
                  <button type="button" className="btn-small is-no" onClick={() => onRemoveFriend(f.id)}>
                    Yes, remove
                  </button>
                  <button type="button" className="btn-small" onClick={() => setConfirmRemove(null)}>
                    Keep
                  </button>
                </div>
              ) : (
                <button type="button" className="btn-small" onClick={() => setConfirmRemove(f.id)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {outgoing.length > 0 && (
        <>
          <h3 className="badges-subheading">Waiting for them ({outgoing.length})</h3>
          <ul className="friend-list">
            {outgoing.map((f) => (
              <li key={f.id} className="friend-row is-pending">
                <Avatar url={f.avatarUrl} name={f.username} size={32} />
                <div className="friend-info">
                  <strong>{f.username}</strong>
                  <span>Request sent</span>
                </div>
                <button type="button" className="btn-small" onClick={() => onDecline(f.id)}>
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="badges-subheading">Shared with you ({sharedTasks.length})</h3>
      {sharedTasks.length === 0 ? (
        <div className="empty-box">When a friend adds you to a task, it shows up here.</div>
      ) : (
        <ul className="cards-stack">
          {sharedTasks.map((t) => {
            const late = t.status === 'pending' && (t.isOverdue || new Date(t.deadline).getTime() < Date.now());
            return (
              <li key={t.id} className={`shared-task-row ${late ? 'is-overdue' : ''}`}>
                <Avatar url={t.owner?.avatarUrl} name={t.owner?.username} size={32} />
                <div className="task-main-col">
                  <span className="shared-owner">{t.owner?.username || 'Friend'}</span>
                  <h3 className={`task-name ${t.status === 'completed' ? 'is-struck' : ''}`}>{t.title}</h3>
                  <div className="task-time-line">
                    <span>{formatDateTime(t.deadline)}</span>
                  </div>
                </div>
                <div className="task-side-col">
                  <PriorityPill priority={t.priority} />
                  <span className={`shared-status ${t.status === 'completed' ? 'is-done' : late ? 'is-late' : ''}`}>
                    {t.status === 'completed' ? 'Done' : late ? 'Overdue' : 'Pending'}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Only accepted friends with "Allow task sharing" ON can be picked
function ShareWithPicker({ friends, value, onChange }) {
  if (!friends || friends.length === 0) {
    return <p className="share-hint">Add friends in the Friends tab to share tasks with them.</p>;
  }
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <div className="share-picker">
      {friends.map((f) => {
        const id = String(f.id);
        const on = value.includes(id);
        const blocked = f.allowTaskSharing === false;
        return (
          <button
            key={f.id}
            type="button"
            className={`share-chip ${on ? 'is-on' : ''} ${blocked ? 'is-blocked' : ''}`}
            onClick={() => !blocked && toggle(id)}
            aria-pressed={on}
            disabled={blocked && !on}
            title={blocked ? `${f.username} turned off task sharing` : undefined}
          >
            <Avatar url={f.avatarUrl} name={f.username} size={20} />
            {f.username}
            {blocked && <span className="share-chip-note">sharing off</span>}
            {on && <span className="check-mark">✓</span>}
          </button>
        );
      })}
    </div>
  );
}

const LEADERBOARD_SORTS = [
  { id: 'xp', label: 'XP' },
  { id: 'streak', label: 'Win streak' },
  { id: 'ontime', label: 'On time' },
  { id: 'badges', label: 'Badges' },
];

const VISIBILITY_TEXT = {
  public: 'Everyone can see you here.',
  friends: 'Only your friends can see you here.',
  private: 'You are hidden. Only you can see your own row.',
};

function LeaderboardView({ onOpenSettings }) {
  const [scope, setScope] = useState('global');
  const [sort, setSort] = useState('xp');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    apiClient
      .get('/leaderboard', { params: { scope, sort } })
      .then(({ data: d }) => {
        if (!alive) return;
        setData(d);
        setError('');
      })
      .catch((err) => alive && setError(err?.response?.data?.message || 'Could not load the leaderboard.'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [scope, sort]);

  const valueOf = (r) =>
    sort === 'streak' ? r.winStreak : sort === 'ontime' ? r.tasksOnTime : sort === 'badges' ? r.badgeCount : r.xp;
  const unit = sort === 'streak' ? 'wins' : sort === 'ontime' ? 'on time' : sort === 'badges' ? 'badges' : 'XP';
  const entries = data?.entries || [];
  const meOutside = data?.me && !entries.some((r) => r.isMe);

  return (
    <section className="panel-surface">
      <h2 className="panel-title">Leaderboard</h2>
      <p className="panel-subtitle">
        {VISIBILITY_TEXT[data?.myVisibility || 'public']}{' '}
        <button type="button" className="link-btn" onClick={onOpenSettings}>
          Change who sees you
        </button>
      </p>

      <div className="board-controls">
        <div className="segmented" role="tablist" aria-label="Who to compare with">
          {[
            { id: 'global', label: 'Everyone' },
            { id: 'friends', label: 'Friends' },
          ].map((o) => (
            <button
              key={o.id}
              type="button"
              role="tab"
              aria-selected={scope === o.id}
              className={scope === o.id ? 'is-active' : ''}
              onClick={() => {
                if (o.id === scope) return;
                setLoading(true);
                setScope(o.id);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>

        <label className="sort-box">
          <select
            className="sort-dropdown"
            value={sort}
            onChange={(e) => {
              setLoading(true);
              setSort(e.target.value);
            }}
            aria-label="Sort leaderboard"
          >
            {LEADERBOARD_SORTS.map((o) => (
              <option key={o.id} value={o.id}>
                Sort: {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <div className="api-status-banner">{error}</div>}
      {loading && !data ? (
        <div className="empty-box">Loading leaderboard...</div>
      ) : entries.length === 0 ? (
        <div className="empty-box">Nobody here yet.</div>
      ) : (
        <ol className={`board-list ${loading ? 'is-loading' : ''}`}>
          {entries.map((r) => (
            <li key={r.id} className={`board-row ${r.isMe ? 'is-me' : ''} ${r.rank <= 3 ? `is-top is-top-${r.rank}` : ''}`}>
              <span className="board-rank">{r.rank}</span>
              <Avatar url={r.avatarUrl} name={r.username} size={34} />
              <span className="board-name">
                <strong>
                  {r.username}
                  {r.isMe && <em className="board-you">you</em>}
                  {r.isFriend && !r.isMe && <em className="board-friend">friend</em>}
                </strong>
                <span>LVL {r.level}</span>
              </span>
              <span className="board-value">
                {valueOf(r)} <small>{unit}</small>
              </span>
            </li>
          ))}
        </ol>
      )}

      {meOutside && (
        <p className="board-me-note">
          Your rank: <strong>#{data.me.rank}</strong> of {data.total} ({valueOf(data.me)} {unit})
        </p>
      )}
    </section>
  );
}

function ToggleRow({ title, text, checked, onChange, disabled }) {
  return (
    <label className={`setting-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="setting-text">
        <strong>{title}</strong>
        <span>{text}</span>
      </span>
      <input
        type="checkbox"
        className="setting-switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function SettingsView({ me, onUserUpdated }) {
  const settings = me?.settings || { leaderboardVisibility: 'public', searchableByEmail: true, allowTaskSharing: true };
  const [saving, setSaving] = useState('');
  const [note, setNote] = useState(null);
  const [username, setUsername] = useState(me?.username || '');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');

  const flash = (ok, text) => {
    setNote({ ok, text });
    setTimeout(() => setNote(null), 3500);
  };

  const saveSetting = async (patch, label) => {
    setSaving(label);
    try {
      const { data } = await apiClient.put('/auth/settings', patch);
      onUserUpdated(data.user);
      flash(true, 'Saved.');
    } catch (err) {
      flash(false, err?.response?.data?.message || 'Could not save.');
    } finally {
      setSaving('');
    }
  };

  const saveUsername = async (e) => {
    e.preventDefault();
    if (!username.trim() || username.trim() === me?.username) return;
    setSaving('username');
    try {
      const { data } = await apiClient.put('/auth/profile', { username: username.trim() });
      onUserUpdated(data.user);
      flash(true, 'Username changed.');
    } catch (err) {
      flash(false, err?.response?.data?.message || 'Could not change username.');
    } finally {
      setSaving('');
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    setSaving('password');
    try {
      const { data } = await apiClient.put('/auth/password', { currentPassword: currentPw, newPassword: newPw });
      onUserUpdated(data.user);
      setCurrentPw('');
      setNewPw('');
      flash(true, 'Password saved.');
    } catch (err) {
      setCurrentPw('');
      flash(false, err?.response?.data?.message || 'Could not change password.');
    } finally {
      setSaving('');
    }
  };

  return (
    <section className="panel-surface settings-panel">
      <h2 className="panel-title">Settings</h2>
      <p className="panel-subtitle">Light and dark mode stay on the top bar.</p>
      {note && <div className={`settings-note ${note.ok ? 'is-ok' : 'is-bad'}`}>{note.text}</div>}

      <h3 className="badges-subheading">Privacy</h3>
      <div className="setting-row is-stacked">
        <span className="setting-text">
          <strong>Who can see me on the leaderboard</strong>
          <span>{VISIBILITY_TEXT[settings.leaderboardVisibility]}</span>
        </span>
        <div className="segmented" role="radiogroup" aria-label="Leaderboard visibility">
          {[
            { id: 'public', label: 'Public' },
            { id: 'friends', label: 'Friends' },
            { id: 'private', label: 'Private' },
          ].map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={settings.leaderboardVisibility === o.id}
              className={settings.leaderboardVisibility === o.id ? 'is-active' : ''}
              disabled={saving === 'visibility'}
              onClick={() => saveSetting({ leaderboardVisibility: o.id }, 'visibility')}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <ToggleRow
        title="Let people find me by Gmail"
        text="When off, nobody can send you a friend request with your Gmail."
        checked={settings.searchableByEmail}
        disabled={saving === 'search'}
        onChange={(v) => saveSetting({ searchableByEmail: v }, 'search')}
      />
      <ToggleRow
        title="Allow task sharing"
        text="When off, friends cannot add you to their tasks, and you are removed from tasks already shared with you."
        checked={settings.allowTaskSharing}
        disabled={saving === 'share'}
        onChange={(v) => saveSetting({ allowTaskSharing: v }, 'share')}
      />

      <h3 className="badges-subheading">Account</h3>
      <div className="setting-row is-stacked">
        <span className="setting-text">
          <strong>Gmail</strong>
          <span>
            {me?.email}
            {me?.googleLinked ? ' · linked to Google' : ''}
          </span>
        </span>
      </div>

      <form className="setting-row is-stacked" onSubmit={saveUsername}>
        <span className="setting-text">
          <strong>Username</strong>
          <span>3 to 20 letters, numbers, dots or underscores.</span>
        </span>
        <div className="setting-inline">
          <input
            className="text-control"
            value={username}
            maxLength={20}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
          />
          <button type="submit" className="btn-neon-confirm" disabled={saving === 'username' || username.trim() === me?.username}>
            Save
          </button>
        </div>
      </form>

      <form className="setting-row is-stacked" onSubmit={savePassword}>
        <span className="setting-text">
          <strong>{me?.hasPassword === false ? 'Set a password' : 'Change password'}</strong>
          <span>
            {me?.hasPassword === false
              ? 'You signed up with Google. Add a password to also log in with your Gmail and password.'
              : 'At least 6 characters.'}
          </span>
        </span>
        <div className="setting-inline">
          {me?.hasPassword !== false && (
            <input
              type="password"
              className="text-control"
              placeholder="Current password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              autoComplete="current-password"
            />
          )}
          <input
            type="password"
            className="text-control"
            placeholder="New password"
            value={newPw}
            minLength={6}
            onChange={(e) => setNewPw(e.target.value)}
            autoComplete="new-password"
          />
          <button type="submit" className="btn-neon-confirm" disabled={saving === 'password' || newPw.length < 6}>
            Save
          </button>
        </div>
      </form>
    </section>
  );
}

function Dashboard({ currentUser, onLogout }) {
  const [theme, setTheme] = useState(() => localStorage.getItem('duediss-theme') || 'dark');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [me, setMe] = useState(currentUser); // username, email, settings (kept fresh after Settings changes)
  const [showFlashbang, setShowFlashbang] = useState(false);
  const [activeTab, setActiveTab] = useState('Dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('duediss-sidebar') === 'collapsed';
    } catch {
      return false;
    }
  });

  const isCompact = useIsCompact();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // On a phone or tablet the same button slides the drawer in and out.
  // On a laptop it collapses the sidebar to icons, as before.
  const toggleSidebar = () => {
    if (isCompact) {
      setMobileNavOpen((prev) => !prev);
      return;
    }
    setSidebarCollapsed((prev) => {
      try {
        localStorage.setItem('duediss-sidebar', prev ? 'open' : 'collapsed');
      } catch {
        // storage blocked: the toggle still works for this visit
      }
      return !prev;
    });
  };

  const drawerOpen = isCompact && mobileNavOpen;

  // Going back to a wide screen must never leave the drawer stuck open
  useEffect(() => {
    if (!isCompact) setMobileNavOpen(false);
  }, [isCompact]);

  // Freeze the page behind the drawer, and let Escape close it
  useEffect(() => {
    if (!drawerOpen) return undefined;
    document.body.classList.add('has-drawer-open');
    const onKey = (e) => e.key === 'Escape' && setMobileNavOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('has-drawer-open');
      document.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen]);

  const [tasks, setTasks] = useState([]);
  const [friends, setFriends] = useState([]);
  const [incomingRequests, setIncomingRequests] = useState([]);
  const [outgoingRequests, setOutgoingRequests] = useState([]);
  const [sharedTasks, setSharedTasks] = useState([]);
  const [isLoadingTasks, setIsLoadingTasks] = useState(true);
  const [backendNotice, setBackendNotice] = useState('');

  const [filterKey, setFilterKey] = useState('all');
  const [sortKey, setSortKey] = useState('deadline');
  const [selectedTask, setSelectedTask] = useState(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isFabHovered, setIsFabHovered] = useState(false);

  // Gamification & AI integrity tracking state
  const [level, setLevel] = useState(1);
  const [xp, setXp] = useState(0);
  const [xpTarget, setXpTarget] = useState(100);
  const [winStreak, setWinStreak] = useState(0);
  const [loseStreak, setLoseStreak] = useState(0);
  const [totalOverdueEver, setTotalOverdueEver] = useState(0);
  const [roastsReceived, setRoastsReceived] = useState(0);
  const [cheatFlags, setCheatFlags] = useState(0);
  const [cheatWarning, setCheatWarning] = useState(null);

  // Roaster state
  const [roastText, setRoastText] = useState('Waiting for roast data...');
  const [isMuted, setIsMuted] = useState(false);
  const [isLoadingRoast, setIsLoadingRoast] = useState(false);
  const [victoryState, setVictoryState] = useState(null);

  const flashTimeoutRef = useRef(null);
  const victoryTimeoutRef = useRef(null);

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    localStorage.setItem('duediss-theme', theme);
  }, [theme]);

  const applyUserSummary = (u) => {
    if (!u) return;
    setMe((prev) => ({ ...(prev || {}), ...u }));
    if (u.theme === 'dark' || u.theme === 'light') {
      setTheme(u.theme);
    }
    if (typeof u.avatarUrl === 'string') setAvatarUrl(u.avatarUrl);
    if (typeof u.level === 'number') setLevel(u.level);
    if (typeof u.xpIntoLevel === 'number') setXp(u.xpIntoLevel);
    else if (typeof u.xp === 'number') setXp(u.xp);
    if (typeof u.xpForNextLevel === 'number') setXpTarget(u.xpForNextLevel);
    if (typeof u.winStreak === 'number') setWinStreak(u.winStreak);
    if (typeof u.loseStreak === 'number') setLoseStreak(u.loseStreak);
    if (typeof u.totalOverdue === 'number') setTotalOverdueEver(u.totalOverdue);
    if (typeof u.roastsReceived === 'number') setRoastsReceived(u.roastsReceived);
    if (typeof u.roasterMuted === 'boolean') setIsMuted(u.roasterMuted);
  };

  const loadTasksFromBackend = async () => {
    setIsLoadingTasks(true);
    try {
      const { data } = await apiClient.get('/tasks', { params: { status: 'all' } });
      const list = Array.isArray(data?.tasks) ? data.tasks.map(normalizeTask) : [];
      setTasks(list);
      setBackendNotice('');
    } catch (err) {
      setBackendNotice(
        err?.response?.status === 401
          ? 'Backend requires login token for live tasks.'
          : 'Backend API unreachable right now.'
      );
    } finally {
      setIsLoadingTasks(false);
    }
  };

  const loadFriendsFromBackend = async () => {
    try {
      const [{ data: f }, { data: sh }] = await Promise.all([
        apiClient.get('/friends'),
        apiClient.get('/tasks/shared'),
      ]);
      setFriends(Array.isArray(f?.friends) ? f.friends : []);
      setIncomingRequests(Array.isArray(f?.incoming) ? f.incoming : []);
      setOutgoingRequests(Array.isArray(f?.outgoing) ? f.outgoing : []);
      setSharedTasks(Array.isArray(sh?.tasks) ? sh.tasks.map(normalizeTask) : []);
    } catch {
      // Friends are optional: the rest of the app keeps working
    }
  };

  const handleSendRequest = async (email) => {
    const { data } = await apiClient.post('/friends', { email });
    await loadFriendsFromBackend();
    return data; // { status: 'requested' | 'friends', friend }
  };

  const handleRequest = async (friendId, action) => {
    try {
      await apiClient.post(`/friends/requests/${friendId}/${action}`);
      await loadFriendsFromBackend();
    } catch (err) {
      setBackendNotice(err?.response?.data?.message || 'Could not update the friend request.');
    }
  };

  const handleRemoveFriend = async (friendId) => {
    try {
      await apiClient.delete(`/friends/${friendId}`);
      await Promise.all([loadFriendsFromBackend(), loadTasksFromBackend()]);
    } catch (err) {
      setBackendNotice(err?.response?.data?.message || 'Could not remove friend.');
    }
  };

  const handleChangeAvatar = async (file) => {
    const url = await uploadAvatar(file);
    const { data } = await apiClient.put('/auth/profile', { avatarUrl: url });
    if (data?.user) applyUserSummary(data.user);
  };

  const loadProfileFromBackend = async () => {
    try {
      const { data } = await apiClient.get('/auth/me');
      if (data?.user) applyUserSummary(data.user);
    } catch (_) {
      // Unauthenticated or offline before login flow is wired
    }
  };

  const fetchRoastFromBackend = async (levelOverride) => {
    setIsLoadingRoast(true);
    try {
      const params = levelOverride ? { level: levelOverride } : undefined;
      const { data } = await apiClient.get('/roasts/random', { params });
      if (data?.muted) {
        setIsMuted(true);
        setRoastText('roaster muted. win streak reset to 0.');
      } else if (data?.roast) {
        setIsMuted(false);
        setRoastText(data.roast);
        setRoastsReceived((prev) => prev + 1);
      }
    } catch (_) {
      setRoastText('Unable to reach /api/roasts right now.');
    } finally {
      setIsLoadingRoast(false);
    }
  };

  useEffect(() => {
    loadProfileFromBackend();
    loadTasksFromBackend();
    loadFriendsFromBackend();
    fetchRoastFromBackend();

    const intervalId = setInterval(() => {
      loadTasksFromBackend();
      loadFriendsFromBackend();
    }, 60000);

    return () => clearInterval(intervalId);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
      if (victoryTimeoutRef.current) clearTimeout(victoryTimeoutRef.current);
    };
  }, []);

  const pendingTasks = useMemo(() => tasks.filter((t) => t.status === 'pending'), [tasks]);
  const overdueTasks = useMemo(
    () => pendingTasks.filter((t) => t.isOverdue || new Date(t.deadline).getTime() < Date.now()),
    [pendingTasks]
  );

  const hallOfFameTasks = useMemo(
    () =>
      tasks.filter(
        (t) => t.status === 'completed' && !t.farmFlagged && (!t.completedLate || t.lateConfession)
      ),
    [tasks]
  );

  const hallOfShameTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          !t.lateConfession &&
          ((t.status === 'pending' && (t.isOverdue || new Date(t.deadline).getTime() < Date.now())) ||
            (t.status === 'completed' && (t.completedLate || t.farmFlagged)))
      ),
    [tasks]
  );

  const risk = deriveRisk(overdueTasks.length);

  const displayedRoast = isMuted ? 'roaster muted. win streak reset to 0.' : roastText;
  const typedRoast = useTypewriter(displayedRoast, 15);

  const handleToggleTheme = async () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    if (nextTheme === 'light') {
      setShowFlashbang(true);
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
      flashTimeoutRef.current = setTimeout(() => {
        setShowFlashbang(false);
      }, 1500);
    } else {
      setShowFlashbang(false);
    }

    try {
      await apiClient.put('/auth/profile', { theme: nextTheme });
    } catch (_) {
      // Keeps local theme if session/backend isn't active
    }
  };

  const handleCreateTask = async ({ title, subtitle, description, deadline, priority, sharedWith }) => {
    const check = evaluateSuspiciousXp({
      title,
      subtitle,
      description,
      deadlineIso: deadline,
      priority,
    });

    if (check.suspicious) {
      const nextFlags = cheatFlags + 1;
      setCheatFlags(nextFlags);
      setCheatWarning({
        reason: check.reason,
        cheatCount: nextFlags,
      });

      if (!isMuted && nextFlags >= 3) {
        setRoastText(
          `Integrity alert (${nextFlags} suspicious XP flags): High XP claims on minimal tasks are flagged.`
        );
      }
    }

    try {
      const { data } = await apiClient.post('/tasks', {
        title,
        subtitle,
        description,
        deadline,
        priority,
        sharedWith,
      });
      const created = normalizeTask(data);
      setTasks((prev) => [created, ...prev]);
      setBackendNotice('');
    } catch (err) {
      setBackendNotice(
        err?.response?.data?.message || 'Could not save task to backend API.'
      );
    }
  };

  const handleSaveTaskEdit = async (taskId, payload) => {
    try {
      const { data } = await apiClient.put(`/tasks/${taskId}`, payload);
      const updated = normalizeTask(data);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
      setSelectedTask(updated);
    } catch (err) {
      setBackendNotice(err?.response?.data?.message || 'Could not update task.');
    }
  };

  const handleDeleteTask = async (taskId) => {
    try {
      await apiClient.delete(`/tasks/${taskId}`);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      if (selectedTask?.id === taskId) setSelectedTask(null);
    } catch (err) {
      setBackendNotice(err?.response?.data?.message || 'Could not delete task.');
    }
  };

  const handleCompleteTask = async (task) => {
    if (task.status !== 'pending') return;

    try {
      const { data } = await apiClient.put(`/tasks/complete/${task.id}`);
      if (data?.task) {
        const completedNorm = normalizeTask(data.task);
        setTasks((prev) => prev.map((t) => (t.id === task.id ? completedNorm : t)));
        if (selectedTask?.id === task.id) setSelectedTask(completedNorm);
      }
      if (data?.user) {
        applyUserSummary(data.user);
      }

      setVictoryState({
        xpEarned: Number(data?.xpEarned ?? 0),
        late: Boolean(data?.late),
      });

      // Server-side anti-XP-farming check
      if (data?.farming?.flagged) {
        const nextFlags = cheatFlags + 1;
        setCheatFlags(nextFlags);
        setCheatWarning({ reason: data.farming.reason, cheatCount: nextFlags });
      }

      if (victoryTimeoutRef.current) clearTimeout(victoryTimeoutRef.current);
      victoryTimeoutRef.current = setTimeout(() => {
        setVictoryState(null);
      }, 5000);
    } catch (err) {
      setBackendNotice(err?.response?.data?.message || 'Could not complete task.');
    }
  };

  const handleApplyMercyRule = async (taskId) => {
    try {
      const { data } = await apiClient.post(`/tasks/mercy/${taskId}`);
      if (data?.task) {
        const mercyTask = normalizeTask(data.task);
        setTasks((prev) => prev.map((t) => (t.id === taskId ? mercyTask : t)));
        if (selectedTask?.id === taskId) setSelectedTask(mercyTask);
      }
      if (data?.user) {
        applyUserSummary(data.user);
      }
    } catch (err) {
      setBackendNotice(err?.response?.data?.message || 'Could not apply Mercy Rule.');
    }
  };

  const handleRoastAgain = () => {
    if (isMuted) return;
    fetchRoastFromBackend(risk);
  };

  const handleMuteClick = async () => {
    try {
      if (!isMuted) {
        const { data } = await apiClient.put('/roasts/mute');
        setIsMuted(true);
        if (data?.user) applyUserSummary(data.user);
        else setWinStreak(0);
      } else {
        const { data } = await apiClient.put('/roasts/unmute');
        setIsMuted(false);
        if (data?.user) applyUserSummary(data.user);
        fetchRoastFromBackend(risk);
      }
    } catch (_) {
      setIsMuted((prev) => !prev);
    }
  };

  const sortedPending = useMemo(() => {
    const arr = [...pendingTasks];
    if (sortKey === 'priority') {
      arr.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
    } else if (sortKey === 'xp') {
      arr.sort((a, b) => XP_BY_PRIORITY[b.priority] - XP_BY_PRIORITY[a.priority]);
    } else {
      arr.sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime());
    }
    return arr;
  }, [pendingTasks, sortKey]);

  const grouped = useMemo(() => {
    const nowMs = Date.now();
    return {
      overdue: sortedPending.filter((t) => classifyGroup(t, nowMs) === 'overdue'),
      today: sortedPending.filter((t) => classifyGroup(t, nowMs) === 'today'),
      upcoming: sortedPending.filter((t) => classifyGroup(t, nowMs) === 'upcoming'),
    };
  }, [sortedPending]);

  const tasksOnTimeCount = useMemo(
    () => tasks.filter((t) => t.status === 'completed' && !t.completedLate).length,
    [tasks]
  );

  const badgeProgressStats = {
    tasksOnTime: tasksOnTimeCount,
    winStreak,
    totalOverdue: totalOverdueEver,
    loseStreak,
  };

  const xpProgressPct = Math.min(100, Math.round((xp / Math.max(1, xpTarget)) * 100));

  return (
    <div className={`duediss-app ${theme === 'light' ? 'light-mode' : ''}`}>
      {showFlashbang && (
        <div className="flashbang-screen" aria-hidden="true">
          <img src={flashbangCat} alt="" className="flashbang-cat-img" />
          <div className="flashbang-white-veil" />
        </div>
      )}

      <header className="top-nav">
        <div className="top-nav-inner">
          <div className="top-nav-left">
          <button
            type="button"
            className="sidebar-toggle"
            onClick={toggleSidebar}
            aria-label={
              isCompact
                ? mobileNavOpen
                  ? 'Close menu'
                  : 'Open menu'
                : sidebarCollapsed
                ? 'Expand sidebar'
                : 'Collapse sidebar'
            }
            aria-expanded={isCompact ? mobileNavOpen : undefined}
            title={isCompact ? 'Menu' : sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <span className="sidebar-toggle-text">{isCompact ? 'Menu' : sidebarCollapsed ? '›' : '‹'}</span>
          </button>
          <button
            type="button"
            className="logo-btn"
            onClick={() => setActiveTab('Dashboard')}
          >
            <img src="/logo.png" alt="" className="logo-img" onError={(e) => (e.currentTarget.style.display = 'none')} />
            <span className="logo-wordmark">
              Due<span className="logo-accent">Diss</span>
            </span>
          </button>
          </div>

          <div className="nav-status-cluster">
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'light'}
              aria-label="Toggle dark or light theme"
              className={`theme-toggle-pill ${theme}`}
              onClick={handleToggleTheme}
            >
              <span className="pill-side-icon left">D</span>
              <span className="pill-side-icon right">L</span>
              <span className="pill-thumb" />
            </button>

            <ProfileMenu
              user={me}
              avatarUrl={avatarUrl}
              level={level}
              onChangeAvatar={handleChangeAvatar}
              onOpenSettings={() => {
                setActiveTab('Settings');
                setMobileNavOpen(false);
              }}
              onLogout={onLogout}
            />
          </div>
        </div>
      </header>

      {drawerOpen && (
        <button
          type="button"
          className="nav-scrim"
          aria-label="Close menu"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <div className={`main-layout ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
        <Sidebar
          collapsed={sidebarCollapsed}
          drawerOpen={drawerOpen}
          onCloseDrawer={() => setMobileNavOpen(false)}
          activeTab={activeTab}
          onSelect={(tab) => {
            setActiveTab(tab);
            setMobileNavOpen(false);
          }}
          counts={{
            Dashboard: pendingTasks.length,
            Friends: incomingRequests.length + sharedTasks.filter((t) => t.status === 'pending').length,
          }}
          level={level}
          xp={xp}
          xpTarget={xpTarget}
          xpProgressPct={xpProgressPct}
          winStreak={winStreak}
          loseStreak={loseStreak}
        />

        <main className="left-work-area">
          {backendNotice && <div className="api-status-banner">{backendNotice}</div>}

          {activeTab === 'Dashboard' && (
            <>
              <div className="controls-bar">
                <div className="filter-group" role="tablist" aria-label="Task status filters">
                  {[
                    { id: 'all', label: 'All', count: pendingTasks.length },
                    { id: 'overdue', label: 'Overdue', count: grouped.overdue.length },
                    { id: 'today', label: 'Due Today', count: grouped.today.length },
                    { id: 'upcoming', label: 'Upcoming', count: grouped.upcoming.length },
                  ].map((f) => {
                    const isSelected = filterKey === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        className={`filter-chip ${isSelected ? 'is-selected' : ''} ${
                          f.id === 'overdue' && isSelected ? 'is-overdue-chip' : ''
                        }`}
                        onClick={() => setFilterKey(f.id)}
                      >
                        <span>{f.label}</span>
                        <span className="chip-num">{f.count}</span>
                      </button>
                    );
                  })}
                </div>

                <label className="sort-box">
                  <select
                    className="sort-dropdown"
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value)}
                  >
                    <option value="deadline">Sort: Deadline</option>
                    <option value="priority">Sort: Priority</option>
                    <option value="xp">Sort: XP Reward</option>
                  </select>
                </label>
              </div>

              {isLoadingTasks ? (
                <div className="empty-box">Loading tasks...</div>
              ) : (
                [
                  { key: 'overdue', label: 'Overdue', items: grouped.overdue },
                  { key: 'today', label: 'Due Today', items: grouped.today },
                  { key: 'upcoming', label: 'Upcoming', items: grouped.upcoming },
                ]
                  .filter((sec) => filterKey === 'all' || filterKey === sec.key)
                  .map((sec) => (
                    <section key={sec.key} className="group-section">
                      <div className="group-header">
                        <h2
                          className={`group-title ${
                            sec.key === 'overdue' ? 'is-overdue-title' : ''
                          }`}
                        >
                          {sec.key === 'overdue' && <span className="overdue-pulse" />}
                          {sec.label}
                        </h2>
                        <span className="group-count">{sec.items.length}</span>
                        <span className="group-divider" />
                      </div>

                      {sec.items.length > 0 ? (
                        <ul className="cards-stack">
                          {sec.items.map((item) => (
                            <TaskCard
                              key={item.id}
                              task={item}
                              onOpenDetail={setSelectedTask}
                              onToggleComplete={handleCompleteTask}
                            />
                          ))}
                        </ul>
                      ) : (
                        <div className="empty-box">No tasks in {sec.label.toLowerCase()}.</div>
                      )}
                    </section>
                  ))
              )}
            </>
          )}

          {activeTab === 'Calendar' && <CalendarView tasks={tasks} onOpenTask={setSelectedTask} />}

          {activeTab === 'Friends' && (
            <FriendsView
              friends={friends}
              incoming={incomingRequests}
              outgoing={outgoingRequests}
              sharedTasks={sharedTasks}
              myTasks={tasks}
              mySharingOn={me?.settings?.allowTaskSharing !== false}
              onSendRequest={handleSendRequest}
              onAccept={(id) => handleRequest(id, 'accept')}
              onDecline={(id) => handleRequest(id, 'decline')}
              onRemoveFriend={handleRemoveFriend}
              onOpenSettings={() => setActiveTab('Settings')}
            />
          )}

          {activeTab === 'Leaderboard' && <LeaderboardView onOpenSettings={() => setActiveTab('Settings')} />}

          {activeTab === 'Settings' && (
            <SettingsView
              key={me?.username || 'settings'}
              me={me}
              onUserUpdated={(u) => {
                applyUserSummary(u);
                loadFriendsFromBackend();
              }}
            />
          )}

          {activeTab === 'Hall of Fame' && (
            <section className="panel-surface">
              <h2 className="panel-title">Hall of Fame</h2>
              <p className="panel-subtitle">
                Tasks completed on time plus Mercy Rule confessions marked Verified Late.
              </p>

              {hallOfFameTasks.length > 0 ? (
                <ul className="cards-stack">
                  {hallOfFameTasks.map((item) => (
                    <TaskCard
                      key={item.id}
                      task={item}
                      onOpenDetail={setSelectedTask}
                      onToggleComplete={() => {}}
                    />
                  ))}
                </ul>
              ) : (
                <div className="empty-box">No Hall of Fame tasks recorded yet.</div>
              )}
            </section>
          )}

          {activeTab === 'Hall of Shame' && (
            <section className="panel-surface">
              <h2 className="panel-title is-shame">Hall of Shame</h2>
              <p className="panel-subtitle">
                Overdue tasks remain here even when checked off late. Mercy Rule moves a task to Hall of Fame as Verified Late without adding to Win Streak.
              </p>

              <div className="shame-metrics">
                <span>Active Overdue: {overdueTasks.length}</span>
                <span>Lose Streak: {loseStreak}</span>
                <span>Roasts Seen: {roastsReceived}</span>
              </div>

              {hallOfShameTasks.length > 0 ? (
                <ul className="cards-stack">
                  {hallOfShameTasks.map((item) => (
                    <li key={item.id} className="shame-item-card">
                      <div className="shame-item-info" onClick={() => setSelectedTask(item)}>
                        <strong>{item.title}</strong>
                        <span>{formatDateTime(item.deadline)}</span>
                      </div>
                      {item.farmFlagged ? (
                        <span className="farmed-tag" title="Finished under 60 seconds: 0 XP, no Mercy Rule">
                          FARMED
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="mercy-action-btn"
                          onClick={() => handleApplyMercyRule(item.id)}
                        >
                          Mercy Rule
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty-box">No overdue tasks in the Hall of Shame.</div>
              )}
            </section>
          )}

          {activeTab === 'Badges & Stats' && (
            <section className="panel-surface">
              <h2 className="panel-title">Badges &amp; Stats</h2>

              <div className="stats-summary-grid">
                <div className="stat-card">
                  <span className="stat-card-label">Level</span>
                  <strong className="stat-card-value">{level}</strong>
                </div>
                <div className="stat-card">
                  <span className="stat-card-label">Current XP</span>
                  <strong className="stat-card-value">{xp}</strong>
                </div>
                <div className="stat-card">
                  <span className="stat-card-label">Win Streak</span>
                  <strong className="stat-card-value">{winStreak}</strong>
                </div>
                <div className="stat-card">
                  <span className="stat-card-label">Overdue Tasks</span>
                  <strong className="stat-card-value is-hot">{overdueTasks.length}</strong>
                </div>
              </div>

              <h3 className="badges-subheading">Badges (6)</h3>
              <div className="badges-grid">
                {BADGE_DEFINITIONS.map((badge) => {
                  const unlocked = badge.check(badgeProgressStats);
                  return (
                    <div
                      key={badge.id}
                      className={`badge-card ${unlocked ? 'is-unlocked' : 'is-locked'} ${
                        badge.type === 'shame' ? 'is-shame-badge' : ''
                      }`}
                    >
                      <div className="badge-card-top">
                        <span className="badge-name">{badge.name}</span>
                      </div>
                      <p className="badge-desc">{badge.description}</p>
                      <span className="badge-state-label">
                        {unlocked ? 'Unlocked' : 'Locked'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {activeTab === 'Dashboard' && (
            <div className="fab-container">
              <button
                type="button"
                aria-label="Add Task"
                className={`fab-pill-btn ${isFabHovered ? 'is-expanded' : ''}`}
                onMouseEnter={() => setIsFabHovered(true)}
                onMouseLeave={() => setIsFabHovered(false)}
                onFocus={() => setIsFabHovered(true)}
                onBlur={() => setIsFabHovered(false)}
                onClick={() => setIsAddModalOpen(true)}
              >
                <span className="fab-plus-icon">
                  +
                </span>
                <span className="fab-expand-text">Add Task</span>
              </button>
            </div>
          )}
        </main>

        <aside className="right-roaster-area" aria-label="roaster.ai panel">
          <div className="roaster-box-card">
            <div className="roaster-top-bar">
              <div className="roaster-brand-left">
                <img src={aiLogo} alt="roaster.ai logo" className="roaster-mini-logo" />
                <span>roaster.ai</span>
              </div>
              <span className={`risk-tag risk-${risk.toLowerCase()}`}>
                Risk: {risk}
              </span>
            </div>

            <div className="terminal-box">
              <div className="terminal-header-bar">
                <span className="terminal-session-label">roaster://live-session</span>
              </div>
              <div className="terminal-content">
                <p className="terminal-text" aria-live="polite">
                  <span className="terminal-arrow">&gt; </span>
                  {isLoadingRoast ? 'Fetching roast...' : typedRoast}
                  <span className="terminal-caret">▌</span>
                </p>
              </div>
            </div>

            <div className="roaster-btn-row">
              <button
                type="button"
                className="btn-roast-again"
                onClick={handleRoastAgain}
                disabled={isMuted || isLoadingRoast}
              >
                <span>Roast Me Again</span>
              </button>

              <button
                type="button"
                className={`btn-mute-roaster ${isMuted ? 'is-muted' : ''}`}
                onClick={handleMuteClick}
                title="Muting resets Win Streak to 0"
              >
                <span>{isMuted ? 'Unmute Roaster' : 'Mute (-Streak)'}</span>
              </button>
            </div>

            <VictoryMemePanel
              victoryState={victoryState}
              completedCount={hallOfFameTasks.length}
            />
          </div>
        </aside>
      </div>

      <AddTaskModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSubmitTask={handleCreateTask}
        friends={friends}
      />

      <TaskDetailModal
        task={selectedTask}
        onClose={() => setSelectedTask(null)}
        onSaveEdit={handleSaveTaskEdit}
        onDeleteTask={handleDeleteTask}
      />

      <CheatWarningModal
        warning={cheatWarning}
        onDismiss={() => setCheatWarning(null)}
      />
    </div>
  );
}
// Shows the Login / Sign up screen until we have a valid token, then the dashboard.
export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(null);
  const theme = localStorage.getItem('duediss-theme') || 'dark';

  useEffect(() => {
    const handleLogout = () => {
      setToken(null);
      setUser(null);
    };
    window.addEventListener('duediss-logout', handleLogout);
    return () => window.removeEventListener('duediss-logout', handleLogout);
  }, []);

  // Already logged in from before? Load who we are.
  useEffect(() => {
    if (!token || user) return;
    apiClient
      .get('/auth/me')
      .then(({ data }) => setUser(data.user))
      .catch(() => {});
  }, [token, user]);

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
  };

  if (!token) {
    return (
      <AuthScreen
        theme={theme}
        onAuthenticated={(u) => {
          setUser(u);
          setToken(localStorage.getItem(TOKEN_KEY));
        }}
      />
    );
  }

  return <Dashboard key={token} currentUser={user} onLogout={handleLogout} />;
}
