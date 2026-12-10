import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sun,
  Moon,
  RefreshCw,
  Cat,
  Plus,
  Check,
  Pencil,
  Trash2,
  Clock,
  AlertTriangle,
  Trophy,
  ArrowUpDown,
  Zap,
  X,
  Sparkles,
  Award,
  Lock,
  ShieldAlert,
  LogOut,
  LayoutDashboard,
  CalendarDays,
  Users,
  Skull,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  UserMinus,
  WandSparkles,
  Flame,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
} from 'lucide-react';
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
        {task.status === 'completed' && <Check size={14} strokeWidth={3} />}
      </button>

      <div className="task-main-col">
        <div className="task-heading-line">
          <h3 className={`task-name ${task.status === 'completed' ? 'is-struck' : ''}`}>
            {task.title}
          </h3>

          {isLate && (
            <span className="late-tag">
              <AlertTriangle size={11} />
              LATE
            </span>
          )}

          {task.lateConfession && (
            <span className="verified-late-tag">Verified Late</span>
          )}

          {task.farmFlagged && (
            <span className="farmed-tag" title="Completed under 60 seconds: 0 XP">
              <ShieldAlert size={11} />
              FARMED
            </span>
          )}

          {task.sharedWith.length > 0 && (
            <span className="shared-tag" title="Shared with friends">
              <Users size={11} />
              {task.sharedWith.length}
            </span>
          )}
        </div>

        {task.subtitle && <p className="task-subtitle-line">{task.subtitle}</p>}

        <div className="task-time-line">
          <Clock size={13} />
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
                <AlertTriangle size={11} />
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
            <X size={18} />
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
                  <Clock size={13} />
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
                    <Pencil size={14} />
                    <span>Edit Task</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn-detail-delete"
                  onClick={() => onDeleteTask(task.id)}
                >
                  <Trash2 size={14} />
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
            <X size={18} />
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
              <Plus size={16} strokeWidth={2.6} />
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
            <ShieldAlert size={16} />
            AI Integrity Check
          </span>
          <button
            type="button"
            className="card-icon-btn"
            onClick={onDismiss}
            aria-label="Close warning"
          >
            <X size={18} />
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
          <Trophy size={13} />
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
              <Sparkles size={15} />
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

function ProfileMenu({ user, avatarUrl, level, onChangeAvatar, onLogout }) {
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
        <ChevronDown size={14} />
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
              <span className="avatar-edit-overlay">
                <Camera size={16} />
              </span>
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
            <Camera size={15} />
            {uploading ? 'Uploading...' : 'Change profile picture'}
          </button>
          <button type="button" className="profile-item is-danger" onClick={onLogout}>
            <LogOut size={15} />
            Log out
          </button>

          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={handleFile} />
        </div>
      )}
    </div>
  );
}

const SIDEBAR_ITEMS = [
  { id: 'Dashboard', icon: LayoutDashboard },
  { id: 'Calendar', icon: CalendarDays },
  { id: 'Friends', icon: Users },
  { id: 'Hall of Fame', icon: Trophy },
  { id: 'Hall of Shame', icon: Skull },
  { id: 'Badges & Stats', icon: Award },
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
        Menu
        <X size={16} />
      </button>

      <nav className="side-nav-list">
        {SIDEBAR_ITEMS.map(({ id, icon: Icon }) => (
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
            <Icon size={17} />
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
            <Flame size={13} /> {winStreak} win
          </span>
          <span className="is-hot">
            <Skull size={13} /> {loseStreak} lose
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
    return saved && Array.isArray(saved.sessions) ? saved : { sessions: [], source: '' };
  } catch {
    return { sessions: [], source: '' };
  }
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
      const next = { sessions: data.sessions || [], source: data.source || '' };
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
      setPlanError(err?.response?.data?.message || 'The AI organizer could not be reached.');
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
          <WandSparkles size={15} />
          {planning ? 'Planning...' : sessions.length ? 'Re-plan with AI' : 'Plan my week with AI'}
        </button>
      </div>

      {(planError || plan.source) && (
        <div className="calendar-ai-note">
          {planError ||
            (plan.source === 'gemini'
              ? `Gemini planned ${sessions.length} work session${sessions.length === 1 ? '' : 's'}.`
              : `Offline planner scheduled ${sessions.length} session${sessions.length === 1 ? '' : 's'} (Gemini unavailable).`)}
        </div>
      )}

      <div className="calendar-toolbar">
        <button type="button" className="card-icon-btn" onClick={() => moveMonth(-1)} aria-label="Previous month">
          <ChevronLeft size={18} />
        </button>
        <strong className="calendar-month">
          {cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </strong>
        <button type="button" className="card-icon-btn" onClick={() => moveMonth(1)} aria-label="Next month">
          <ChevronRight size={18} />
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
            ...planned.map((s) => ({ kind: 'plan', id: `p-${s.taskId}-${s.start}`, label: `${s.start} ${s.title}` })),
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
              key={`${s.taskId}-${s.start}`}
              type="button"
              className="agenda-row is-plan"
              onClick={() => task && onOpenTask(task)}
            >
              <span className="agenda-time">{s.start}</span>
              <span className="agenda-main">
                <strong>Work on: {s.title}</strong>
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

function FriendsView({ friends, sharedTasks, myTasks, onAddFriend, onRemoveFriend }) {
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const friend = await onAddFriend(query.trim());
      setMessage({ ok: true, text: `${friend.username} added. You can now share tasks with each other.` });
      setQuery('');
    } catch (err) {
      setMessage({ ok: false, text: err?.response?.data?.message || 'Could not add friend.' });
    } finally {
      setBusy(false);
    }
  };

  const sharingCount = myTasks.filter((t) => t.sharedWith.length > 0).length;

  return (
    <section className="panel-surface">
      <h2 className="panel-title">Friends</h2>
      <p className="panel-subtitle">
        Share tasks so your friends can see your deadlines and keep you accountable. You are sharing{' '}
        {sharingCount} task{sharingCount === 1 ? '' : 's'}.
      </p>

      <form className="friend-add-row" onSubmit={handleAdd}>
        <input
          type="text"
          className="text-control"
          placeholder="Friend's username or email"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="btn-neon-confirm" disabled={busy}>
          <UserPlus size={15} />
          <span>{busy ? 'Adding...' : 'Add friend'}</span>
        </button>
      </form>
      {message && <p className={`friend-msg ${message.ok ? 'is-ok' : 'is-bad'}`}>{message.text}</p>}

      <h3 className="badges-subheading">Your friends ({friends.length})</h3>
      {friends.length === 0 ? (
        <div className="empty-box">No friends yet. Add one by username.</div>
      ) : (
        <ul className="friend-list">
          {friends.map((f) => (
            <li key={f.id} className="friend-row">
              <Avatar url={f.avatarUrl} name={f.username} size={36} />
              <div className="friend-info">
                <strong>{f.username}</strong>
                <span>
                  LVL {f.level} · {f.winStreak} win streak
                </span>
              </div>
              <button
                type="button"
                className="card-icon-btn"
                title={`Remove ${f.username}`}
                onClick={() => onRemoveFriend(f.id)}
              >
                <UserMinus size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3 className="badges-subheading">Shared with you ({sharedTasks.length})</h3>
      {sharedTasks.length === 0 ? (
        <div className="empty-box">When a friend shares a task with you, it shows up here.</div>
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
                    <Clock size={13} />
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

function ShareWithPicker({ friends, value, onChange }) {
  if (!friends || friends.length === 0) {
    return <p className="share-hint">Add friends in the Friends tab to share tasks with them.</p>;
  }
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <div className="share-picker">
      {friends.map((f) => {
        const on = value.includes(String(f.id));
        return (
          <button
            key={f.id}
            type="button"
            className={`share-chip ${on ? 'is-on' : ''}`}
            onClick={() => toggle(String(f.id))}
            aria-pressed={on}
          >
            <Avatar url={f.avatarUrl} name={f.username} size={20} />
            {f.username}
            {on && <Check size={13} strokeWidth={3} />}
          </button>
        );
      })}
    </div>
  );
}

function Dashboard({ currentUser, onLogout }) {
  const [theme, setTheme] = useState(() => localStorage.getItem('duediss-theme') || 'dark');
  const [avatarUrl, setAvatarUrl] = useState('');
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
      setSharedTasks(Array.isArray(sh?.tasks) ? sh.tasks.map(normalizeTask) : []);
    } catch {
      // Friends are optional: the rest of the app keeps working
    }
  };

  const handleAddFriend = async (username) => {
    const { data } = await apiClient.post('/friends', { username });
    await loadFriendsFromBackend();
    return data.friend;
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
            {isCompact ? (
              <Menu size={18} />
            ) : sidebarCollapsed ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
          <button
            type="button"
            className="logo-btn"
            onClick={() => setActiveTab('Dashboard')}
          >
            <span className="logo-icon-wrap">
              <Zap size={17} strokeWidth={2.5} />
            </span>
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
              <span className="pill-side-icon left">
                <Moon size={13} />
              </span>
              <span className="pill-side-icon right">
                <Sun size={13} />
              </span>
              <span className="pill-thumb">
                {theme === 'light' ? <Sun size={13} /> : <Moon size={13} />}
              </span>
            </button>

            <ProfileMenu
              user={currentUser}
              avatarUrl={avatarUrl}
              level={level}
              onChangeAvatar={handleChangeAvatar}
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
            Friends: sharedTasks.filter((t) => t.status === 'pending').length,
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
                  <ArrowUpDown size={14} />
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
              sharedTasks={sharedTasks}
              myTasks={tasks}
              onAddFriend={handleAddFriend}
              onRemoveFriend={handleRemoveFriend}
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
                          <ShieldAlert size={11} />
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
                        {unlocked ? <Award size={16} /> : <Lock size={15} />}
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
                  <Plus size={22} strokeWidth={2.8} />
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
                <RefreshCw size={14} />
                <span>Roast Me Again</span>
              </button>

              <button
                type="button"
                className={`btn-mute-roaster ${isMuted ? 'is-muted' : ''}`}
                onClick={handleMuteClick}
                title="Muting resets Win Streak to 0"
              >
                <Cat size={16} />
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
