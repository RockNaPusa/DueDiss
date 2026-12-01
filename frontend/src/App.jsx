import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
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
  User,
  Award,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import flashbangCat from './assets/flashbang-cat.jpg';
import aiLogo from './assets/ai.png';
import './App.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 4500,
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('duediss-token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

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

const NAV_TABS = ['Dashboard', 'Hall of Fame', 'Hall of Shame', 'Badges & Stats'];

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
    xpEarned: Number(raw.xpEarned ?? raw.xpValue ?? 0),
    memeUrl: raw.memeUrl || '',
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

function AddTaskModal({ isOpen, onClose, onSubmitTask }) {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadlineLocal, setDeadlineLocal] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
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

          {errorMsg && <p className="modal-error">{errorMsg}</p>}

          <div className="modal-actions">
            <button type="button" className="btn-cancel-subtle" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-neon-confirm">
              <Plus size={16} strokeWidth={2.6} />
              <span>+ Add</span>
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

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('duediss-theme') || 'dark');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [showFlashbang, setShowFlashbang] = useState(false);
  const [activeTab, setActiveTab] = useState('Dashboard');

  const [tasks, setTasks] = useState([]);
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
    fetchRoastFromBackend();

    const intervalId = setInterval(() => {
      loadTasksFromBackend();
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
    () => tasks.filter((t) => t.status === 'completed' && (!t.completedLate || t.lateConfession)),
    [tasks]
  );

  const hallOfShameTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          !t.lateConfession &&
          ((t.status === 'pending' && (t.isOverdue || new Date(t.deadline).getTime() < Date.now())) ||
            (t.status === 'completed' && t.completedLate))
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

  const handleCreateTask = async ({ title, subtitle, description, deadline, priority }) => {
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

          <nav className="tab-list" aria-label="Primary sections">
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  className={`tab-item ${active ? 'active' : ''} ${
                    tab === 'Hall of Shame' && active ? 'shame' : ''
                  }`}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab}
                </button>
              );
            })}
          </nav>

          <div className="nav-status-cluster">
            <div className="profile-xp-group">
              <div className="profile-avatar-slot" title="User profile">
                {avatarUrl ? (
                  <img src={avatarUrl} alt="User avatar" className="profile-avatar-img" />
                ) : (
                  <User size={16} />
                )}
              </div>

              <div className="xp-box">
                <div className="xp-top-row">
                  <span className="xp-level-text">LVL {level}</span>
                  <span className="xp-fraction-text">
                    {xp} / {xpTarget} XP
                  </span>
                </div>
                <div className="xp-bar-bg">
                  <div className="xp-bar-fill" style={{ width: `${xpProgressPct}%` }} />
                </div>
              </div>
            </div>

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
          </div>
        </div>
      </header>

      <div className="main-layout">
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
                      <button
                        type="button"
                        className="mercy-action-btn"
                        onClick={() => handleApplyMercyRule(item.id)}
                      >
                        Mercy Rule
                      </button>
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