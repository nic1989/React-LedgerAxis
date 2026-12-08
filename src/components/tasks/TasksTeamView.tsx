import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  FileText,
  History,
  Link2,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import { downloadStoredFile, uploadFileToServer } from '../../lib/api';
import { advanceDateByRecurrence } from '../../lib/communicationHelpers';
import {
  daysUntil,
  formatDateShort,
  formatDateTimeShort,
  formatFileSize,
  formatStatusLabel,
  generateSafeId,
  getStatusTextClass,
} from '../../lib/formatters';
import { addTaskComment, fetchTaskComments } from '../../services/firestoreService';
import { validateEmail, validateFullName } from '../../lib/validators';
import {
  FINANCIAL_YEARS,
  type Client,
  type PracticeTask,
  type StaffDepartment,
  type StaffMember,
  type StaffRole,
  type TaskAssignee,
  type TaskAttachment,
  type TaskChecklistItem,
  type TaskComment,
  type TaskPriority,
  type TaskRecurrence,
  type TaskStatus,
  type UserProfile,
} from '../../types';

interface TasksTeamViewProps {
  clients: Client[];
  staffMembers: StaffMember[];
  tasks: PracticeTask[];
  pendingStaffRequests?: UserProfile[];
  isBootstrapAdmin?: boolean;
  currentUserName: string;
  currentUserEmail: string;
  onApproveStaffRequest?: (targetUser: UserProfile, staffRole: StaffRole) => Promise<void>;
  onDeclineStaffRequest?: (targetUser: UserProfile) => Promise<void>;
  onCreateTask: (
    input: Omit<
      PracticeTask,
      'id' | 'assigneeEmails' | 'commentCount' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onUpdateTask: (
    taskId: string,
    updates: Partial<Omit<PracticeTask, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onCreateStaff: (
    input: Omit<StaffMember, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateStaff: (
    staffId: string,
    updates: Partial<Omit<StaffMember, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onDeleteStaff: (staffId: string) => Promise<void>;
  onSeedDefaults?: () => Promise<void>;
  onRefreshTasks: () => Promise<void>;
}

type TasksTab = 'tasks' | 'approvals' | 'workload' | 'history' | 'productivity';

const TASK_CATEGORIES: PracticeTask['category'][] = [
  'GST',
  'ITR',
  'TDS',
  'Audit',
  'ROC',
  'Advance Tax',
  'Billing',
  'Advisory',
  'Internal',
];

const TASK_PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
const TASK_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'pending_approval', 'approved', 'completed', 'blocked'];
const TASK_RECURRENCES: TaskRecurrence[] = ['none', 'weekly', 'monthly', 'quarterly', 'yearly'];
const STAFF_ROLES: StaffRole[] = [
  'Partner',
  'Manager',
  'Senior CA',
  'Article Assistant',
  'Tax Executive',
  'Audit Executive',
];
const STAFF_DEPARTMENTS: StaffDepartment[] = [
  'GST',
  'Direct Tax',
  'Audit & Assurance',
  'ROC & Corporate',
  'Advisory',
  'Practice Admin',
];

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function isTaskClosed(status: TaskStatus): boolean {
  return status === 'completed' || status === 'approved';
}

function isTaskOverdue(task: PracticeTask): boolean {
  if (isTaskClosed(task.status)) return false;
  if (!task.dueDate) return false;
  return daysUntil(task.dueDate) < 0;
}

export function TasksTeamView({
  clients,
  staffMembers,
  tasks,
  pendingStaffRequests = [],
  isBootstrapAdmin = false,
  currentUserName,
  currentUserEmail,
  onApproveStaffRequest,
  onDeclineStaffRequest,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onCreateStaff,
  onUpdateStaff,
  onDeleteStaff,
  onSeedDefaults,
  onRefreshTasks,
}: TasksTeamViewProps) {
  const [activeTab, setActiveTab] = useState<TasksTab>('tasks');
  const [requestRoleDrafts, setRequestRoleDrafts] = useState<Record<string, StaffRole>>({});
  const [processingRequestUid, setProcessingRequestUid] = useState<string | null>(null);

  // Task Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [onlyOverdue, setOnlyOverdue] = useState(false);

  // History Filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyStaffFilter, setHistoryStaffFilter] = useState('all');

  // Modals & Drawer
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Create Task Form State
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formClientId, setFormClientId] = useState('');
  const [formCategory, setFormCategory] = useState<PracticeTask['category']>('GST');
  const [formFy, setFormFy] = useState<string>(FINANCIAL_YEARS[0]);
  const [formPriority, setFormPriority] = useState<TaskPriority>('medium');
  const [formDueDate, setFormDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return d.toISOString().slice(0, 10);
  });
  const [formRecurrence, setFormRecurrence] = useState<TaskRecurrence>('none');
  const [formEstimatedHours, setFormEstimatedHours] = useState('4');
  const [formRequiresApproval, setFormRequiresApproval] = useState(true);
  const [formAssigneeIds, setFormAssigneeIds] = useState<string[]>([]);
  const [formDependsOnIds, setFormDependsOnIds] = useState<string[]>([]);
  const [formChecklistText, setFormChecklistText] = useState(
    'Verify source ledgers & client documents\nPrepare computation & working papers\nUpload draft for manager review'
  );

  // Staff Modal State
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('Senior CA');
  const [staffDepartment, setStaffDepartment] = useState<StaffDepartment>('GST');
  const [staffCapacity, setStaffCapacity] = useState('40');
  const [staffCanApprove, setStaffCanApprove] = useState(false);
  const [staffActive, setStaffActive] = useState(true);
  const [taskFormError, setTaskFormError] = useState<string | null>(null);
  const [staffFormError, setStaffFormError] = useState<string | null>(null);

  // Task Detail Drawer State
  const [drawerComments, setDrawerComments] = useState<TaskComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newCommentBody, setNewCommentBody] = useState('');
  const [newChecklistItemTitle, setNewChecklistItemTitle] = useState('');
  const [approvalNoteInput, setApprovalNoteInput] = useState('');
  const [loggedHoursDraft, setLoggedHoursDraft] = useState('');
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) || null,
    [tasks, selectedTaskId]
  );

  const taskMap = useMemo(() => {
    const m = new Map<string, PracticeTask>();
    for (const t of tasks) m.set(t.id, t);
    return m;
  }, [tasks]);

  const activeStaff = useMemo(() => staffMembers.filter((s) => s.active), [staffMembers]);

  // Load comments whenever selected task changes
  useEffect(() => {
    if (!selectedTask) {
      setDrawerComments([]);
      return;
    }
    setLoggedHoursDraft(String(selectedTask.loggedHours || 0));
    setApprovalNoteInput(selectedTask.approvalNote || '');
    let cancelled = false;
    setLoadingComments(true);
    fetchTaskComments(selectedTask.id)
      .then((list) => {
        if (!cancelled) setDrawerComments(list);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTask?.id]);

  // Dependency check helper
  const getIncompleteDependencies = (task: PracticeTask): PracticeTask[] => {
    const ids = task.dependsOnTaskIds || [];
    const unresolved: PracticeTask[] = [];
    for (const depId of ids) {
      const dep = taskMap.get(depId);
      if (dep && !isTaskClosed(dep.status)) {
        unresolved.push(dep);
      }
    }
    return unresolved;
  };

  // Metrics
  const overdueTasks = useMemo(() => tasks.filter(isTaskOverdue), [tasks]);
  const pendingApprovalTasks = useMemo(
    () => tasks.filter((t) => t.status === 'pending_approval' || (t.requiresApproval && t.approvalStatus === 'pending' && t.status === 'in_progress')),
    [tasks]
  );
  const awaitingManagerQueue = useMemo(
    () => tasks.filter((t) => t.status === 'pending_approval'),
    [tasks]
  );
  const openTasksCount = useMemo(() => tasks.filter((t) => !isTaskClosed(t.status)).length, [tasks]);
  const completedTasks = useMemo(
    () =>
      tasks
        .filter((t) => isTaskClosed(t.status))
        .sort((a, b) => (b.completedAt || b.dueDate || '').localeCompare(a.completedAt || a.dueDate || '')),
    [tasks]
  );

  // Filtered active/all tasks
  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (clientFilter !== 'all' && t.clientId !== clientFilter) return false;
      if (assigneeFilter !== 'all') {
        const hasAssignee = (t.assignees || []).some(
          (a) => a.staffId === assigneeFilter || a.email.toLowerCase() === assigneeFilter.toLowerCase()
        );
        if (!hasAssignee) return false;
      }
      if (onlyOverdue && !isTaskOverdue(t)) return false;
      if (q) {
        const hay = `${t.title} ${t.clientName} ${t.category} ${t.description} ${(t.assignees || [])
          .map((a) => a.name)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, searchQuery, statusFilter, priorityFilter, categoryFilter, clientFilter, assigneeFilter, onlyOverdue]);

  // Filtered completion history
  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return completedTasks.filter((t) => {
      if (historyStaffFilter !== 'all') {
        const match = (t.assignees || []).some(
          (a) => a.staffId === historyStaffFilter || a.email.toLowerCase() === historyStaffFilter.toLowerCase()
        );
        if (!match) return false;
      }
      if (q) {
        const hay = `${t.title} ${t.clientName} ${t.approvedByName} ${t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [completedTasks, historySearch, historyStaffFilter]);

  // Staff workload & productivity computations
  const staffMetrics = useMemo(() => {
    return staffMembers.map((member) => {
      const assigned = tasks.filter((t) =>
        (t.assignees || []).some(
          (a) => a.staffId === member.id || a.email.toLowerCase() === member.email.toLowerCase()
        )
      );
      const active = assigned.filter((t) => !isTaskClosed(t.status));
      const done = assigned.filter((t) => isTaskClosed(t.status));
      const overdue = active.filter(isTaskOverdue);
      const urgent = active.filter((t) => t.priority === 'urgent' || t.priority === 'high');
      const awaitingApproval = active.filter((t) => t.status === 'pending_approval');

      const activeEstHours = active.reduce((acc, t) => acc + (t.estimatedHours || 0), 0);
      const totalEstHours = assigned.reduce((acc, t) => acc + (t.estimatedHours || 0), 0);
      const totalLoggedHours = assigned.reduce((acc, t) => acc + (t.loggedHours || 0), 0);

      const onTimeDone = done.filter((t) => {
        if (!t.completedAt || !t.dueDate) return true;
        return t.completedAt.slice(0, 10) <= t.dueDate.slice(0, 10);
      });
      const onTimeRate = done.length > 0 ? Math.round((onTimeDone.length / done.length) * 100) : 100;

      const approvalTracked = done.filter((t) => t.requiresApproval);
      const approvedFirstPass = approvalTracked.filter((t) => t.approvalStatus === 'approved');
      const approvalRate =
        approvalTracked.length > 0 ? Math.round((approvedFirstPass.length / approvalTracked.length) * 100) : 100;

      const capacity = Math.max(1, member.weeklyCapacityHours || 40);
      const utilizationPct = Math.round((activeEstHours / capacity) * 100);

      return {
        id: member.id,
        member,
        totalAssigned: assigned.length,
        activeCount: active.length,
        completedCount: done.length,
        overdueCount: overdue.length,
        urgentCount: urgent.length,
        awaitingApprovalCount: awaitingApproval.length,
        activeEstHours,
        totalEstHours,
        totalLoggedHours,
        onTimeRate,
        approvalRate,
        utilizationPct,
      };
    });
  }, [staffMembers, tasks]);

  const showToast = (msg: string) => {
    setFeedbackBanner(msg);
    setTimeout(() => setFeedbackBanner((prev) => (prev === msg ? null : prev)), 4500);
  };

  // Handlers: Create Task
  const resetTaskForm = () => {
    setFormTitle('');
    setFormDescription('');
    setFormClientId(clients[0]?.id || '');
    setFormCategory('GST');
    setFormFy(FINANCIAL_YEARS[0]);
    setFormPriority('medium');
    const d = new Date();
    d.setDate(d.getDate() + 5);
    setFormDueDate(d.toISOString().slice(0, 10));
    setFormRecurrence('none');
    setFormEstimatedHours('4');
    setFormRequiresApproval(true);
    setFormAssigneeIds(activeStaff[0] ? [activeStaff[0].id] : []);
    setFormDependsOnIds([]);
    setFormChecklistText(
      'Verify source ledgers & client documents\nPrepare computation & working papers\nUpload draft for manager review'
    );
  };

  const handleOpenCreateTask = () => {
    resetTaskForm();
    setTaskFormError(null);
    setShowTaskModal(true);
  };

  const handleSubmitCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = formTitle.trim();
    if (title.length < 3) {
      setTaskFormError('Task title must be at least 3 characters.');
      return;
    }
    if (!formDueDate) {
      setTaskFormError('Please select a due date for this task.');
      return;
    }
    const estHours = Number(formEstimatedHours);
    if (Number.isNaN(estHours) || estHours < 0 || estHours > 500) {
      setTaskFormError('Estimated hours must be a valid number between 0 and 500.');
      return;
    }
    setTaskFormError(null);
    setBusyMessage('Creating task...');
    try {
      const matchedClient = clients.find((c) => c.id === formClientId);
      const assignees: TaskAssignee[] = staffMembers
        .filter((s) => formAssigneeIds.includes(s.id))
        .map((s) => ({
          staffId: s.id,
          name: s.name,
          email: s.email,
          role: s.role,
        }));

      const checklist: TaskChecklistItem[] = formChecklistText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 30)
        .map((line) => ({
          id: generateSafeId('chk'),
          title: line.slice(0, 200),
          completed: false,
          completedBy: '',
          completedAt: '',
        }));

      await onCreateTask({
        clientId: matchedClient?.id || '',
        clientName: matchedClient?.name || 'Internal Practice',
        title: formTitle.trim(),
        description: formDescription.trim(),
        category: formCategory,
        financialYear: formFy,
        priority: formPriority,
        status: 'todo',
        dueDate: formDueDate,
        assignees,
        checklist,
        attachments: [],
        dependsOnTaskIds: formDependsOnIds,
        recurrence: formRecurrence,
        requiresApproval: formRequiresApproval,
        approvalStatus: formRequiresApproval ? 'pending' : 'not_required',
        approvedByName: '',
        approvedAt: '',
        approvalNote: '',
        estimatedHours: Math.max(0, Number(formEstimatedHours) || 0),
        loggedHours: 0,
        completedAt: '',
        linkedComplianceId: '',
      });
      setShowTaskModal(false);
      showToast(`Task "${formTitle.trim()}" created and assigned.`);
    } finally {
      setBusyMessage(null);
    }
  };

  // Handlers: Recurring next task spawn
  const spawnNextRecurringTask = async (sourceTask: PracticeTask) => {
    if (!sourceTask.recurrence || sourceTask.recurrence === 'none') return;
    const nextDue = advanceDateByRecurrence(sourceTask.dueDate, sourceTask.recurrence);
    const resetChecklist: TaskChecklistItem[] = (sourceTask.checklist || []).map((c) => ({
      id: generateSafeId('chk'),
      title: c.title,
      completed: false,
      completedBy: '',
      completedAt: '',
    }));
    await onCreateTask({
      clientId: sourceTask.clientId,
      clientName: sourceTask.clientName,
      title: sourceTask.title,
      description: sourceTask.description,
      category: sourceTask.category,
      financialYear: sourceTask.financialYear,
      priority: sourceTask.priority,
      status: 'todo',
      dueDate: nextDue,
      assignees: sourceTask.assignees,
      checklist: resetChecklist,
      attachments: [],
      dependsOnTaskIds: [],
      recurrence: sourceTask.recurrence,
      requiresApproval: sourceTask.requiresApproval,
      approvalStatus: sourceTask.requiresApproval ? 'pending' : 'not_required',
      approvedByName: '',
      approvedAt: '',
      approvalNote: '',
      estimatedHours: sourceTask.estimatedHours,
      loggedHours: 0,
      completedAt: '',
      linkedComplianceId: sourceTask.linkedComplianceId,
    });
    showToast(`Next ${sourceTask.recurrence} cycle scheduled for ${formatDateShort(nextDue)}.`);
  };

  // Handlers: Status / Approval transitions
  const handleStatusChange = async (task: PracticeTask, nextStatus: TaskStatus) => {
    if (isTaskClosed(nextStatus)) {
      const blockedBy = getIncompleteDependencies(task);
      if (blockedBy.length > 0) {
        showToast(
          `Cannot complete yet — waiting on prerequisite: ${blockedBy.map((b) => b.title).join(', ')}`
        );
        return;
      }
    }
    const updates: Partial<PracticeTask> = { status: nextStatus };
    if (nextStatus === 'completed') {
      updates.completedAt = new Date().toISOString();
    } else if (nextStatus === 'pending_approval') {
      updates.approvalStatus = 'pending';
    } else if (nextStatus === 'approved') {
      updates.approvalStatus = 'approved';
      updates.approvedByName = currentUserName;
      updates.approvedAt = new Date().toISOString();
      updates.completedAt = new Date().toISOString();
    }
    await onUpdateTask(task.id, updates);
    if (isTaskClosed(nextStatus) && task.recurrence !== 'none') {
      await spawnNextRecurringTask(task);
    }
  };

  const handleManagerApproval = async (task: PracticeTask, approve: boolean) => {
    if (approve) {
      const blockedBy = getIncompleteDependencies(task);
      if (blockedBy.length > 0) {
        showToast(
          `Blocked by incomplete prerequisite task(s): ${blockedBy.map((b) => b.title).join(', ')}`
        );
        return;
      }
    }
    setBusyMessage(approve ? 'Approving work...' : 'Requesting revisions...');
    try {
      const nowIso = new Date().toISOString();
      if (approve) {
        await onUpdateTask(task.id, {
          status: 'approved',
          approvalStatus: 'approved',
          approvedByName: currentUserName,
          approvedAt: nowIso,
          approvalNote: approvalNoteInput.trim() || 'Reviewed and approved.',
          completedAt: nowIso,
        });
        showToast(`Approved "${task.title}".`);
        if (task.recurrence !== 'none') {
          await spawnNextRecurringTask(task);
        }
      } else {
        await onUpdateTask(task.id, {
          status: 'in_progress',
          approvalStatus: 'changes_requested',
          approvedByName: currentUserName,
          approvedAt: nowIso,
          approvalNote: approvalNoteInput.trim() || 'Please revise and resubmit.',
        });
        showToast(`Returned "${task.title}" for revisions.`);
      }
    } finally {
      setBusyMessage(null);
    }
  };

  // Handlers: Checklist
  const handleToggleChecklist = async (task: PracticeTask, itemId: string) => {
    const nextList = (task.checklist || []).map((item) =>
      item.id === itemId
        ? {
            ...item,
            completed: !item.completed,
            completedBy: !item.completed ? currentUserName : '',
            completedAt: !item.completed ? new Date().toISOString().slice(0, 10) : '',
          }
        : item
    );
    await onUpdateTask(task.id, { checklist: nextList });
  };

  const handleAddChecklistItem = async (task: PracticeTask) => {
    const text = newChecklistItemTitle.trim();
    if (!text) return;
    const nextList: TaskChecklistItem[] = [
      ...(task.checklist || []),
      {
        id: generateSafeId('chk'),
        title: text.slice(0, 200),
        completed: false,
        completedBy: '',
        completedAt: '',
      },
    ];
    await onUpdateTask(task.id, { checklist: nextList });
    setNewChecklistItemTitle('');
  };

  const handleRemoveChecklistItem = async (task: PracticeTask, itemId: string) => {
    const nextList = (task.checklist || []).filter((i) => i.id !== itemId);
    await onUpdateTask(task.id, { checklist: nextList });
  };

  // Handlers: Assignees in Drawer
  const handleToggleTaskAssignee = async (task: PracticeTask, member: StaffMember) => {
    const exists = (task.assignees || []).some((a) => a.staffId === member.id);
    const nextAssignees: TaskAssignee[] = exists
      ? (task.assignees || []).filter((a) => a.staffId !== member.id)
      : [
          ...(task.assignees || []),
          { staffId: member.id, name: member.name, email: member.email, role: member.role },
        ];
    await onUpdateTask(task.id, { assignees: nextAssignees });
  };

  // Handlers: Dependencies in Drawer
  const handleToggleTaskDependency = async (task: PracticeTask, depId: string) => {
    if (depId === task.id) return;
    const current = task.dependsOnTaskIds || [];
    const exists = current.includes(depId);
    const next = exists ? current.filter((id) => id !== depId) : [...current, depId].slice(0, 10);
    await onUpdateTask(task.id, { dependsOnTaskIds: next });
  };

  // Handlers: Attachments
  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!selectedTask || !e.target.files?.length) return;
    const file = e.target.files[0];
    setUploadingAttachment(true);
    try {
      const uploaded = await uploadFileToServer(file, selectedTask.clientId || 'internal');
      const nextAttachment: TaskAttachment = {
        id: generateSafeId('att'),
        name: uploaded.originalName,
        storagePath: uploaded.storagePath,
        fileSize: uploaded.fileSize,
        mimeType: uploaded.mimeType,
        uploadedByName: currentUserName,
        uploadedAt: new Date().toISOString().slice(0, 10),
      };
      await onUpdateTask(selectedTask.id, {
        attachments: [...(selectedTask.attachments || []), nextAttachment].slice(0, 15),
      });
      showToast(`Attached "${uploaded.originalName}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to upload attachment.');
    } finally {
      setUploadingAttachment(false);
      if (attachmentInputRef.current) attachmentInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = async (task: PracticeTask, attId: string) => {
    const next = (task.attachments || []).filter((a) => a.id !== attId);
    await onUpdateTask(task.id, { attachments: next });
  };

  // Handlers: Comments
  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !newCommentBody.trim()) return;
    const body = newCommentBody.trim();
    setNewCommentBody('');
    try {
      await addTaskComment(selectedTask, body);
      const updated = await fetchTaskComments(selectedTask.id);
      setDrawerComments(updated);
      await onRefreshTasks();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not post comment.');
    }
  };

  // Handlers: Staff CRUD
  const openAddStaffModal = () => {
    setEditingStaff(null);
    setStaffName('');
    setStaffEmail('');
    setStaffRole('Senior CA');
    setStaffDepartment('GST');
    setStaffCapacity('40');
    setStaffCanApprove(false);
    setStaffActive(true);
    setStaffFormError(null);
    setShowStaffModal(true);
  };

  const openEditStaffModal = (member: StaffMember) => {
    setEditingStaff(member);
    setStaffName(member.name);
    setStaffEmail(member.email);
    setStaffRole(member.role);
    setStaffDepartment(member.department);
    setStaffCapacity(String(member.weeklyCapacityHours || 40));
    setStaffCanApprove(member.canApprove);
    setStaffActive(member.active);
    setStaffFormError(null);
    setShowStaffModal(true);
  };

  const handleSubmitStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameErr = validateFullName(staffName);
    if (nameErr) {
      setStaffFormError(nameErr);
      return;
    }
    const emailErr = validateEmail(staffEmail);
    if (emailErr) {
      setStaffFormError(emailErr);
      return;
    }
    const normalizedEmail = staffEmail.trim().toLowerCase();
    const duplicate = staffMembers.find(
      (s) => s.email.toLowerCase() === normalizedEmail && s.id !== editingStaff?.id
    );
    if (duplicate) {
      setStaffFormError(`A team member with email ${normalizedEmail} already exists.`);
      return;
    }
    const cap = Number(staffCapacity);
    if (Number.isNaN(cap) || cap < 5 || cap > 80) {
      setStaffFormError('Weekly capacity must be between 5 and 80 hours.');
      return;
    }
    setStaffFormError(null);
    setBusyMessage(editingStaff ? 'Updating staff member...' : 'Adding team member...');
    try {
      if (editingStaff) {
        await onUpdateStaff(editingStaff.id, {
          name: staffName.trim(),
          email: normalizedEmail,
          role: staffRole,
          department: staffDepartment,
          weeklyCapacityHours: cap,
          canApprove: staffCanApprove,
          active: staffActive,
        });
        showToast(`Updated ${staffName.trim()}.`);
      } else {
        await onCreateStaff({
          name: staffName.trim(),
          email: normalizedEmail,
          role: staffRole,
          department: staffDepartment,
          weeklyCapacityHours: cap,
          canApprove: staffCanApprove,
          active: staffActive,
        });
        showToast(`Added ${staffName.trim()} to practice team.`);
      }
      setShowStaffModal(false);
    } finally {
      setBusyMessage(null);
    }
  };

  // Export Productivity Report CSV
  const handleExportProductivityCsv = () => {
    const headers = [
      'Staff Name',
      'Email',
      'Role',
      'Department',
      'Weekly Capacity (Hrs)',
      'Total Assigned',
      'Active Tasks',
      'Completed / Approved',
      'Overdue Active',
      'On-Time Rate (%)',
      'Approval Rate (%)',
      'Estimated Hours',
      'Logged Hours',
      'Utilization (%)',
    ];
    const rows = staffMetrics.map((m) => [
      `"${m.member.name.replace(/"/g, '""')}"`,
      `"${m.member.email}"`,
      `"${m.member.role}"`,
      `"${m.member.department}"`,
      m.member.weeklyCapacityHours,
      m.totalAssigned,
      m.activeCount,
      m.completedCount,
      m.overdueCount,
      m.onTimeRate,
      m.approvalRate,
      m.totalEstHours,
      m.totalLoggedHours,
      m.utilizationPct,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LedgerAxis_Team_Productivity_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Exported employee productivity report CSV.');
  };

  // Columns: Main Task Table
  const taskColumns: ColumnDef<PracticeTask>[] = [
    {
      key: 'title',
      header: 'Task & Client',
      sortable: true,
      sortValue: (t) => t.title,
      render: (t) => {
        const doneChecks = (t.checklist || []).filter((c) => c.completed).length;
        const totalChecks = (t.checklist || []).length;
        const unresolvedDeps = getIncompleteDependencies(t);
        const overdue = isTaskOverdue(t);
        return (
          <div className="min-w-[230px]">
            <div className="flex items-center gap-1.5">
              {unresolvedDeps.length > 0 && (
                <span title={`Waiting on: ${unresolvedDeps.map((d) => d.title).join(', ')}`}>
                  <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                </span>
              )}
              <span className="font-medium text-slate-900">{t.title}</span>
              {t.recurrence !== 'none' && (
                <span title={`Recurring ${t.recurrence}`}>
                  <RefreshCw className="w-3 h-3 text-teal-700 shrink-0" />
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
              <span>{t.clientName}</span>
              <span aria-hidden="true">·</span>
              <span>{t.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">FY {t.financialYear}</span>
              {totalChecks > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 font-mono">
                    <CheckSquare className="w-3 h-3 text-slate-400" />
                    {doneChecks}/{totalChecks}
                  </span>
                </>
              )}
              {(t.attachments?.length || 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 font-mono">
                    <Paperclip className="w-3 h-3 text-slate-400" />
                    {t.attachments.length}
                  </span>
                </>
              )}
              {(t.commentCount || 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 font-mono">
                    <MessageSquare className="w-3 h-3 text-slate-400" />
                    {t.commentCount}
                  </span>
                </>
              )}
              {overdue && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-700 font-medium">Overdue</span>
                </>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'assignees',
      header: 'Team Assigned',
      sortable: true,
      sortValue: (t) => (t.assignees || []).map((a) => a.name).join(', '),
      render: (t) => {
        const list = t.assignees || [];
        if (list.length === 0) return <span className="text-xs text-slate-400">Unassigned</span>;
        return (
          <div className="text-xs text-slate-700 max-w-[190px]">
            <div className="font-medium text-slate-900 truncate">{list[0].name}</div>
            {list.length > 1 && (
              <div className="text-slate-500 truncate">
                +{list.length - 1} more ({list.slice(1).map((a) => a.name.split(' ')[0]).join(', ')})
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'priority',
      header: 'Priority',
      sortable: true,
      sortValue: (t) => PRIORITY_WEIGHT[t.priority] || 0,
      render: (t) => (
        <span className={`text-xs ${getStatusTextClass(t.priority)}`}>
          {formatStatusLabel(t.priority)}
        </span>
      ),
    },
    {
      key: 'dueDate',
      header: 'Due Date',
      sortable: true,
      sortValue: (t) => t.dueDate || '9999-99-99',
      render: (t) => {
        const d = t.dueDate ? daysUntil(t.dueDate) : 0;
        const closed = isTaskClosed(t.status);
        return (
          <div className="font-mono text-xs tabular-nums whitespace-nowrap">
            <div className={closed ? 'text-slate-500' : d < 0 ? 'text-red-700 font-medium' : 'text-slate-800'}>
              {formatDateShort(t.dueDate)}
            </div>
            {!closed && t.dueDate && (
              <div className={`text-[11px] ${d < 0 ? 'text-red-600' : d <= 3 ? 'text-amber-700' : 'text-slate-400'}`}>
                {d < 0 ? `${Math.abs(d)}d late` : d === 0 ? 'Due today' : `In ${d}d`}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'hours',
      header: 'Effort',
      align: 'right',
      sortable: true,
      sortValue: (t) => t.loggedHours || 0,
      render: (t) => (
        <span className="font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
          {t.loggedHours || 0}h / {t.estimatedHours || 0}h
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status & Approval',
      sortable: true,
      sortValue: (t) => t.status,
      render: (t) => (
        <div className="text-xs whitespace-nowrap">
          <div className={getStatusTextClass(t.status)}>{formatStatusLabel(t.status)}</div>
          {t.requiresApproval && (
            <div className="text-[11px] text-slate-500">
              Mgr: {formatStatusLabel(t.approvalStatus)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (t) => (
        <div
          className="inline-flex items-center justify-end gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          {t.status === 'pending_approval' ? (
            <button
              type="button"
              onClick={() => handleManagerApproval(t, true)}
              className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Approve
            </button>
          ) : !isTaskClosed(t.status) ? (
            <button
              type="button"
              onClick={() =>
                handleStatusChange(t, t.requiresApproval ? 'pending_approval' : 'completed')
              }
              className="px-2.5 py-1 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.requiresApproval ? 'Submit Review' : 'Complete'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setSelectedTaskId(t.id)}
            className="px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-50 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open
          </button>
        </div>
      ),
    },
  ];

  // Columns: Completion History Table
  const historyColumns: ColumnDef<PracticeTask>[] = [
    {
      key: 'title',
      header: 'Completed Work Item',
      sortable: true,
      sortValue: (t) => t.title,
      render: (t) => (
        <div>
          <div className="font-medium text-slate-900">{t.title}</div>
          <div className="text-xs text-slate-500">
            {t.clientName} · {t.category} · FY {t.financialYear}
          </div>
        </div>
      ),
    },
    {
      key: 'assignees',
      header: 'Completed By',
      sortable: true,
      sortValue: (t) => (t.assignees || []).map((a) => a.name).join(', '),
      render: (t) => (
        <span className="text-xs text-slate-700">
          {(t.assignees || []).map((a) => a.name).join(', ') || '—'}
        </span>
      ),
    },
    {
      key: 'completedAt',
      header: 'Completion vs Due',
      sortable: true,
      sortValue: (t) => t.completedAt || '',
      render: (t) => {
        const completedDay = (t.completedAt || '').slice(0, 10);
        const onTime = !completedDay || !t.dueDate || completedDay <= t.dueDate.slice(0, 10);
        return (
          <div className="font-mono text-xs tabular-nums">
            <div className="text-slate-900">{formatDateShort(t.completedAt)}</div>
            <div className={onTime ? 'text-emerald-700' : 'text-red-700'}>
              Due {formatDateShort(t.dueDate)} · {onTime ? 'On Time' : 'Late'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'hours',
      header: 'Logged / Est',
      align: 'right',
      sortable: true,
      sortValue: (t) => t.loggedHours || 0,
      render: (t) => (
        <span className="font-mono text-xs tabular-nums text-slate-700">
          {t.loggedHours || 0}h / {t.estimatedHours || 0}h
        </span>
      ),
    },
    {
      key: 'approval',
      header: 'Manager Sign-Off',
      sortable: true,
      sortValue: (t) => t.approvedByName || '',
      render: (t) => (
        <div className="text-xs">
          <div className="text-slate-900 font-medium">
            {t.approvedByName || (t.requiresApproval ? 'Approved' : 'Self-Completed')}
          </div>
          {t.approvalNote && <div className="text-slate-500 max-w-[220px] truncate">{t.approvalNote}</div>}
        </div>
      ),
    },
  ];

  // Columns: Productivity Report Table
  type ProductivityRow = (typeof staffMetrics)[number];
  const productivityColumns: ColumnDef<ProductivityRow>[] = [
    {
      key: 'name',
      header: 'Team Member',
      sortable: true,
      sortValue: (r) => r.member.name,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.member.name}</div>
          <div className="text-xs text-slate-500">
            {r.member.role} · {r.member.department}
          </div>
        </div>
      ),
    },
    {
      key: 'assigned',
      header: 'Assigned',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalAssigned,
      render: (r) => <span className="font-mono text-xs tabular-nums">{r.totalAssigned}</span>,
    },
    {
      key: 'completed',
      header: 'Completed',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.completedCount,
      render: (r) => (
        <span className="font-mono text-xs tabular-nums font-medium text-emerald-700">
          {r.completedCount}
        </span>
      ),
    },
    {
      key: 'overdue',
      header: 'Overdue',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.overdueCount,
      render: (r) => (
        <span
          className={`font-mono text-xs tabular-nums ${
            r.overdueCount > 0 ? 'text-red-700 font-medium' : 'text-slate-500'
          }`}
        >
          {r.overdueCount}
        </span>
      ),
    },
    {
      key: 'onTime',
      header: 'On-Time Rate',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.onTimeRate,
      render: (r) => (
        <span
          className={`font-mono text-xs tabular-nums font-medium ${
            r.onTimeRate >= 85 ? 'text-emerald-700' : r.onTimeRate >= 65 ? 'text-amber-700' : 'text-red-700'
          }`}
        >
          {r.onTimeRate}%
        </span>
      ),
    },
    {
      key: 'approvalRate',
      header: 'Mgr Approval',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.approvalRate,
      render: (r) => <span className="font-mono text-xs tabular-nums">{r.approvalRate}%</span>,
    },
    {
      key: 'hours',
      header: 'Logged / Est Hrs',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalLoggedHours,
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-slate-700">
          {r.totalLoggedHours}h / {r.totalEstHours}h
        </span>
      ),
    },
    {
      key: 'utilization',
      header: 'Active Load',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.utilizationPct,
      render: (r) => (
        <div className="inline-flex items-center gap-2 justify-end">
          <div className="w-16 h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${
                r.utilizationPct > 100
                  ? 'bg-red-600'
                  : r.utilizationPct > 80
                  ? 'bg-amber-600'
                  : 'bg-teal-600'
              }`}
              style={{ width: `${Math.min(100, r.utilizationPct)}%` }}
            />
          </div>
          <span className="font-mono text-xs tabular-nums w-9 text-right">{r.utilizationPct}%</span>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Tasks, Team & Productivity
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Assign multi-member client engagements, enforce task dependencies & manager sign-off, and monitor staff workload.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {staffMembers.length === 0 && onSeedDefaults && (
            <button
              type="button"
              onClick={onSeedDefaults}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-teal-300 bg-teal-50 text-teal-800 rounded-lg hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Load Sample Team & Tasks
            </button>
          )}
          <button
            type="button"
            onClick={openAddStaffModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Add Staff
          </button>
          <button
            type="button"
            onClick={handleOpenCreateTask}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Task
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {(feedbackBanner || busyMessage) && (
        <div className="px-4 py-2.5 bg-teal-50 border border-teal-200 rounded-lg text-sm text-teal-900 flex items-center justify-between gap-3">
          <span>{busyMessage || feedbackBanner}</span>
          {feedbackBanner && !busyMessage && (
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="text-teal-700 hover:text-teal-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Overdue Alert Strip */}
      {overdueTasks.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" />
            <div className="text-sm text-red-900">
              <strong className="font-semibold">{overdueTasks.length} overdue task{overdueTasks.length > 1 ? 's' : ''}</strong>{' '}
              require immediate escalation:{' '}
              <span className="text-red-800">
                {overdueTasks
                  .slice(0, 3)
                  .map((t) => `${t.title} (${t.clientName})`)
                  .join(' · ')}
                {overdueTasks.length > 3 ? ` +${overdueTasks.length - 3} more` : ''}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('tasks');
              setOnlyOverdue((prev) => !prev);
            }}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-red-300 text-red-800 rounded hover:bg-red-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {onlyOverdue ? 'Show All Tasks' : 'Filter Overdue Only'}
          </button>
        </div>
      )}

      {/* Pending CA Firm Staff Access Requests */}
      {pendingStaffRequests.length > 0 && (
        <div className="bg-white border border-teal-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 bg-teal-50/70 border-b border-teal-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Pending CA Firm Staff Access Requests ({pendingStaffRequests.length})
              </h2>
            </div>
            <span className="text-xs text-slate-600">
              {isBootstrapAdmin
                ? 'Approve verified staff accounts to grant Practice Management access.'
                : 'Only the Managing Partner can approve new Firm Staff accounts.'}
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingStaffRequests.map((reqUser) => {
              const defaultRole: StaffRole = STAFF_ROLES.includes(reqUser.designation as StaffRole)
                ? (reqUser.designation as StaffRole)
                : 'Senior CA';
              const selectedRole = requestRoleDrafts[reqUser.uid] || defaultRole;
              const isBusy = processingRequestUid === reqUser.uid;
              return (
                <div
                  key={reqUser.uid}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900">
                      {reqUser.displayName || reqUser.email.split('@')[0]}
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                      <span className="font-mono">{reqUser.email}</span>
                      <span>·</span>
                      <span>Requested: {reqUser.designation || 'Senior CA'}</span>
                    </div>
                  </div>
                  {isBootstrapAdmin && onApproveStaffRequest && onDeclineStaffRequest && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedRole}
                        onChange={(e) =>
                          setRequestRoleDrafts((prev) => ({
                            ...prev,
                            [reqUser.uid]: e.target.value as StaffRole,
                          }))
                        }
                        disabled={isBusy}
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      >
                        {STAFF_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setProcessingRequestUid(reqUser.uid);
                          try {
                            await onApproveStaffRequest(reqUser, selectedRole);
                          } finally {
                            setProcessingRequestUid(null);
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                      >
                        {isBusy ? 'Approving...' : 'Approve as Staff'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setProcessingRequestUid(reqUser.uid);
                          try {
                            await onDeclineStaffRequest(reqUser);
                          } finally {
                            setProcessingRequestUid(null);
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                      >
                        Keep as Client
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Open Tasks</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {openTasksCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">Across {clients.length} clients</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Overdue Alerts</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
              overdueTasks.length > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {overdueTasks.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Past statutory/target date</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Manager Approval Queue</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
              awaitingManagerQueue.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {awaitingManagerQueue.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {pendingApprovalTasks.length} total requiring sign-off
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Completed & Approved</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
            {completedTasks.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Audited completion log</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-slate-500">Active Practice Team</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {activeStaff.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {activeStaff.filter((s) => s.canApprove).length} manager approvers
          </div>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="border-b border-slate-200 overflow-x-auto">
        <nav className="flex items-center gap-6 -mb-px min-w-max">
          {[
            { id: 'tasks', label: `All Tasks (${tasks.length})`, icon: CheckSquare },
            { id: 'approvals', label: `Manager Approvals (${awaitingManagerQueue.length})`, icon: ShieldCheck },
            { id: 'workload', label: `Staff Workload (${activeStaff.length})`, icon: Users },
            { id: 'history', label: `Completion History (${completedTasks.length})`, icon: History },
            { id: 'productivity', label: 'Productivity Reports', icon: BarChart3 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as TasksTab)}
                className={`inline-flex items-center gap-2 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-teal-700 text-teal-800'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* TAB 1: ALL TASKS */}
      {activeTab === 'tasks' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks, clients, assignees..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">All Statuses</option>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {formatStatusLabel(s)}
                </option>
              ))}
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">All Priorities</option>
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {formatStatusLabel(p)}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">All Categories</option>
              {TASK_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">All Staff</option>
              {staffMembers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600 max-w-[180px]"
            >
              <option value="all">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 px-2 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyOverdue}
                onChange={(e) => setOnlyOverdue(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              Overdue only
            </label>
          </div>

          <DataTable
            data={filteredTasks}
            columns={taskColumns}
            defaultSortKey="dueDate"
            defaultSortDir="asc"
            onRowClick={(row) => setSelectedTaskId(row.id)}
            emptyTitle="No matching tasks found"
            emptyDescription="Create a client or internal task, or adjust your active filters."
            emptyAction={
              <button
                type="button"
                onClick={handleOpenCreateTask}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create First Task
              </button>
            }
          />
        </div>
      )}

      {/* TAB 2: MANAGER APPROVAL QUEUE */}
      {activeTab === 'approvals' && (
        <div className="space-y-4">
          {awaitingManagerQueue.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg py-14 px-6 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
              <h3 className="text-base font-semibold text-slate-900">Approval queue is clear</h3>
              <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
                Tasks submitted for manager review will appear here for sign-off or revision feedback.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {awaitingManagerQueue.map((task) => {
                const doneChecks = (task.checklist || []).filter((c) => c.completed).length;
                const totalChecks = (task.checklist || []).length;
                const unresolvedDeps = getIncompleteDependencies(task);
                return (
                  <div
                    key={task.id}
                    className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-start justify-between gap-4"
                  >
                    <div className="space-y-1.5 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-medium text-slate-900">{task.clientName}</span>
                        <span>·</span>
                        <span>{task.category}</span>
                        <span>·</span>
                        <span className={getStatusTextClass(task.priority)}>
                          {formatStatusLabel(task.priority)} Priority
                        </span>
                        <span>·</span>
                        <span className="font-mono">Due {formatDateShort(task.dueDate)}</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900">{task.title}</h3>
                      {task.description && (
                        <p className="text-sm text-slate-600">{task.description}</p>
                      )}
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
                        <span>
                          Assigned: {(task.assignees || []).map((a) => a.name).join(', ') || 'Unassigned'}
                        </span>
                        <span>·</span>
                        <span className="font-mono">
                          Checklist {doneChecks}/{totalChecks}
                        </span>
                        <span>·</span>
                        <span className="font-mono">
                          Hours {task.loggedHours || 0}h / {task.estimatedHours || 0}h
                        </span>
                        <span>·</span>
                        <span className="font-mono">{task.attachments?.length || 0} files</span>
                      </div>
                      {unresolvedDeps.length > 0 && (
                        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 inline-flex items-center gap-1.5 mt-1">
                          <Lock className="w-3.5 h-3.5" />
                          Prerequisite pending: {unresolvedDeps.map((d) => d.title).join(', ')}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedTaskId(task.id)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded hover:bg-slate-50 cursor-pointer"
                      >
                        Inspect Workpapers
                      </button>
                      <button
                        type="button"
                        onClick={() => handleManagerApproval(task, false)}
                        className="px-3 py-1.5 text-xs font-medium border border-amber-300 bg-amber-50 text-amber-800 rounded hover:bg-amber-100 cursor-pointer"
                      >
                        Request Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => handleManagerApproval(task, true)}
                        className="px-3.5 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 cursor-pointer"
                      >
                        Approve & Complete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: STAFF WORKLOAD DASHBOARD */}
      {activeTab === 'workload' && (
        <div className="space-y-4">
          {staffMetrics.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg py-14 px-6 text-center">
              <Users className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <h3 className="text-base font-semibold text-slate-900">No team members configured yet</h3>
              <p className="text-sm text-slate-500 mt-1 mb-4">
                Add CA partners, managers, articles, and tax executives to track workload capacity and task assignments.
              </p>
              <button
                type="button"
                onClick={openAddStaffModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Add First Team Member
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {staffMetrics.map((m) => (
                <div
                  key={m.member.id}
                  className={`bg-white border rounded-lg p-5 space-y-4 ${
                    m.utilizationPct > 100
                      ? 'border-red-300'
                      : m.member.active
                      ? 'border-slate-200'
                      : 'border-slate-200 opacity-65'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-slate-900">{m.member.name}</h3>
                        {!m.member.active && (
                          <span className="text-[11px] text-slate-500">(Inactive)</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {m.member.role} · {m.member.department}
                        {m.member.canApprove ? ' · Approver' : ''}
                      </div>
                      <div className="text-xs text-slate-400 font-mono mt-0.5">{m.member.email}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditStaffModal(m.member)}
                        className="px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAssigneeFilter(m.member.id);
                          setActiveTab('tasks');
                        }}
                        className="px-2 py-1 text-xs text-teal-800 hover:bg-teal-50 rounded cursor-pointer"
                      >
                        Tasks
                      </button>
                    </div>
                  </div>

                  {/* Capacity Bar */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-slate-600">Weekly Capacity Load</span>
                      <span
                        className={`font-mono tabular-nums font-medium ${
                          m.utilizationPct > 100
                            ? 'text-red-700'
                            : m.utilizationPct > 80
                            ? 'text-amber-700'
                            : 'text-teal-800'
                        }`}
                      >
                        {m.activeEstHours}h / {m.member.weeklyCapacityHours}h ({m.utilizationPct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          m.utilizationPct > 100
                            ? 'bg-red-600'
                            : m.utilizationPct > 80
                            ? 'bg-amber-500'
                            : 'bg-teal-600'
                        }`}
                        style={{ width: `${Math.min(100, m.utilizationPct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Metrics Grid */}
                  <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-center">
                    <div>
                      <div className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                        {m.activeCount}
                      </div>
                      <div className="text-[11px] text-slate-500">Active</div>
                    </div>
                    <div>
                      <div
                        className={`font-mono text-base font-semibold tabular-nums ${
                          m.urgentCount > 0 ? 'text-amber-700' : 'text-slate-700'
                        }`}
                      >
                        {m.urgentCount}
                      </div>
                      <div className="text-[11px] text-slate-500">High/Urg</div>
                    </div>
                    <div>
                      <div
                        className={`font-mono text-base font-semibold tabular-nums ${
                          m.overdueCount > 0 ? 'text-red-700' : 'text-slate-700'
                        }`}
                      >
                        {m.overdueCount}
                      </div>
                      <div className="text-[11px] text-slate-500">Overdue</div>
                    </div>
                    <div>
                      <div className="font-mono text-base font-semibold text-emerald-700 tabular-nums">
                        {m.completedCount}
                      </div>
                      <div className="text-[11px] text-slate-500">Done</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: WORK COMPLETION HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search completed tasks, clients, approvers..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <select
              value={historyStaffFilter}
              onChange={(e) => setHistoryStaffFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">All Staff Members</option>
              {staffMembers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <DataTable
            data={filteredHistory}
            columns={historyColumns}
            defaultSortKey="completedAt"
            defaultSortDir="desc"
            onRowClick={(row) => setSelectedTaskId(row.id)}
            emptyTitle="No completed work history yet"
            emptyDescription="Tasks marked completed or approved by a manager are permanently logged here."
          />
        </div>
      )}

      {/* TAB 5: EMPLOYEE PRODUCTIVITY REPORTS */}
      {activeTab === 'productivity' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Practice Team Productivity & SLA Report
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Aggregated delivery timeliness, manager approval rate, estimated vs. logged hours, and capacity utilization.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportProductivityCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV Report
            </button>
          </div>

          <DataTable
            data={staffMetrics}
            columns={productivityColumns}
            defaultSortKey="completed"
            defaultSortDir="desc"
            emptyTitle="No staff productivity data"
            emptyDescription="Add team members and assign tasks to generate productivity analytics."
          />
        </div>
      )}

      {/* ===================================================================== */}
      {/* CREATE TASK MODAL                                                     */}
      {/* ===================================================================== */}
      {showTaskModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Create Client / Team Task</h2>
              <button
                type="button"
                onClick={() => setShowTaskModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitCreateTask} noValidate className="overflow-y-auto p-6 space-y-4">
              {taskFormError && (
                <div className="p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{taskFormError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Task Title *</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => {
                    setFormTitle(e.target.value);
                    if (taskFormError) setTaskFormError(null);
                  }}
                  placeholder="e.g., GSTR-3B ITC Reconciliation & Filing — Nov 2026"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Client</label>
                  <select
                    value={formClientId}
                    onChange={(e) => setFormClientId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="">Internal Practice Task</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.clientCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category & FY</label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value as PracticeTask['category'])}
                      className="px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      {TASK_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={formFy}
                      onChange={(e) => setFormFy(e.target.value)}
                      className="px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      {FINANCIAL_YEARS.map((fy) => (
                        <option key={fy} value={fy}>
                          FY {fy}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {formatStatusLabel(p)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
                  <input
                    type="date"
                    required
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Recurrence</label>
                  <select
                    value={formRecurrence}
                    onChange={(e) => setFormRecurrence(e.target.value as TaskRecurrence)}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {TASK_RECURRENCES.map((r) => (
                      <option key={r} value={r}>
                        {r === 'none' ? 'One-Time' : formatStatusLabel(r)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Est. Hours</label>
                  <input
                    type="number"
                    min="0"
                    max="500"
                    step="0.5"
                    value={formEstimatedHours}
                    onChange={(e) => setFormEstimatedHours(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {/* Multi-Member Assignment */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Assign Team Members (Select one or multiple)
                </label>
                {activeStaff.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No staff members added yet — you can assign them later after adding staff.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2.5 bg-slate-50/50">
                    {activeStaff.map((member) => {
                      const checked = formAssigneeIds.includes(member.id);
                      return (
                        <label
                          key={member.id}
                          className={`flex items-center gap-2 p-1.5 rounded text-xs cursor-pointer ${
                            checked ? 'bg-teal-50 text-teal-900 font-medium' : 'text-slate-700 hover:bg-white'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setFormAssigneeIds((prev) =>
                                prev.includes(member.id)
                                  ? prev.filter((id) => id !== member.id)
                                  : [...prev, member.id]
                              )
                            }
                            className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                          />
                          <span className="truncate">
                            {member.name} <span className="text-slate-400">({member.role})</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Dependencies */}
              {tasks.filter((t) => !isTaskClosed(t.status)).length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Prerequisite Task Dependencies (Optional)
                  </label>
                  <div className="max-h-28 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50/50">
                    {tasks
                      .filter((t) => !isTaskClosed(t.status))
                      .slice(0, 20)
                      .map((t) => {
                        const checked = formDependsOnIds.includes(t.id);
                        return (
                          <label
                            key={t.id}
                            className="flex items-center gap-2 text-xs text-slate-700 px-1.5 py-1 hover:bg-white rounded cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setFormDependsOnIds((prev) =>
                                  prev.includes(t.id)
                                    ? prev.filter((id) => id !== t.id)
                                    : [...prev, t.id]
                                )
                              }
                              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                            />
                            <span className="truncate">
                              {t.title} — <span className="text-slate-500">{t.clientName}</span>
                            </span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Instructions / Working Notes
                </label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Key computation notes, client specifics, or portal references..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Initial Checklist Items (one per line)
                </label>
                <textarea
                  rows={3}
                  value={formChecklistText}
                  onChange={(e) => setFormChecklistText(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formRequiresApproval}
                  onChange={(e) => setFormRequiresApproval(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                Require Manager / Partner sign-off before final completion
              </label>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTaskModal(false)}
                  className="px-4 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyMessage)}
                  className="px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {busyMessage ? 'Creating...' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* ADD / EDIT STAFF MODAL                                                */}
      {/* ===================================================================== */}
      {showStaffModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editingStaff ? 'Edit Practice Team Member' : 'Add Practice Team Member'}
              </h2>
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitStaff} noValidate className="p-5 space-y-4">
              {staffFormError && (
                <div className="p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{staffFormError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => {
                    setStaffName(e.target.value);
                    if (staffFormError) setStaffFormError(null);
                  }}
                  placeholder="e.g., CA Priya Nair"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Work Email *</label>
                <input
                  type="email"
                  required
                  value={staffEmail}
                  onChange={(e) => {
                    setStaffEmail(e.target.value);
                    if (staffFormError) setStaffFormError(null);
                  }}
                  placeholder="priya.nair@firm.in"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <select
                    value={staffRole}
                    onChange={(e) => setStaffRole(e.target.value as StaffRole)}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {STAFF_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                  <select
                    value={staffDepartment}
                    onChange={(e) => setStaffDepartment(e.target.value as StaffDepartment)}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {STAFF_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Weekly Capacity (Hours)
                </label>
                <input
                  type="number"
                  min="5"
                  max="80"
                  value={staffCapacity}
                  onChange={(e) => setStaffCapacity(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={staffCanApprove}
                    onChange={(e) => setStaffCanApprove(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  Has Manager / Partner approval authority
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={staffActive}
                    onChange={(e) => setStaffActive(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  Active team member
                </label>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                {editingStaff ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteStaff(editingStaff.id);
                      setShowStaffModal(false);
                      showToast(`Removed ${editingStaff.name}.`);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowStaffModal(false)}
                    className="px-3.5 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(busyMessage)}
                    className="px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {editingStaff ? 'Save Changes' : 'Add Member'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TASK DETAIL SLIDE-OVER DRAWER                                         */}
      {/* ===================================================================== */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full border-l border-slate-200 flex flex-col overflow-hidden">
            {/* Drawer Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
              <div className="min-w-0">
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-slate-800">{selectedTask.clientName}</span>
                  <span>·</span>
                  <span>{selectedTask.category}</span>
                  <span>·</span>
                  <span className="font-mono">FY {selectedTask.financialYear}</span>
                  {selectedTask.recurrence !== 'none' && (
                    <>
                      <span>·</span>
                      <span className="text-teal-800 font-medium">
                        Recurring {selectedTask.recurrence}
                      </span>
                    </>
                  )}
                </div>
                <h2 className="text-lg font-semibold text-slate-900 mt-1">{selectedTask.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTaskId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Controls Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Status</label>
                  <select
                    value={selectedTask.status}
                    onChange={(e) => handleStatusChange(selectedTask, e.target.value as TaskStatus)}
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded font-medium text-slate-800"
                  >
                    {TASK_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {formatStatusLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Priority</label>
                  <select
                    value={selectedTask.priority}
                    onChange={(e) =>
                      onUpdateTask(selectedTask.id, { priority: e.target.value as TaskPriority })
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded font-medium text-slate-800"
                  >
                    {TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {formatStatusLabel(p)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={selectedTask.dueDate}
                    onChange={(e) => onUpdateTask(selectedTask.id, { dueDate: e.target.value })}
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Logged / {selectedTask.estimatedHours}h Est
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      step="0.5"
                      value={loggedHoursDraft}
                      onChange={(e) => setLoggedHoursDraft(e.target.value)}
                      onBlur={() => {
                        const num = Math.max(0, Number(loggedHoursDraft) || 0);
                        if (num !== selectedTask.loggedHours) {
                          onUpdateTask(selectedTask.id, { loggedHours: num });
                        }
                      }}
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded text-slate-800"
                    />
                  </div>
                </div>
              </div>

              {selectedTask.description && (
                <div className="text-sm text-slate-700 bg-white border border-slate-200 rounded-lg p-3.5">
                  {selectedTask.description}
                </div>
              )}

              {/* Manager Approval Section */}
              {selectedTask.requiresApproval && (
                <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/40">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <ShieldCheck className="w-4 h-4 text-teal-700" />
                      Manager Approval Workflow
                    </div>
                    <span className={`text-xs ${getStatusTextClass(selectedTask.approvalStatus)}`}>
                      {formatStatusLabel(selectedTask.approvalStatus)}
                    </span>
                  </div>
                  {selectedTask.approvedByName && (
                    <div className="text-xs text-slate-600">
                      Last action by <strong>{selectedTask.approvedByName}</strong> on{' '}
                      {formatDateTimeShort(selectedTask.approvedAt)}
                      {selectedTask.approvalNote ? ` — "${selectedTask.approvalNote}"` : ''}
                    </div>
                  )}
                  <input
                    type="text"
                    value={approvalNoteInput}
                    onChange={(e) => setApprovalNoteInput(e.target.value)}
                    placeholder="Add manager review remarks or sign-off note..."
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedTask.status !== 'pending_approval' && !isTaskClosed(selectedTask.status) && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(selectedTask, 'pending_approval')}
                        className="px-3 py-1.5 text-xs font-medium bg-amber-600 text-white rounded hover:bg-amber-700 cursor-pointer"
                      >
                        Submit for Manager Approval
                      </button>
                    )}
                    {selectedTask.status !== 'approved' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleManagerApproval(selectedTask, true)}
                          className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 cursor-pointer"
                        >
                          Approve Work
                        </button>
                        <button
                          type="button"
                          onClick={() => handleManagerApproval(selectedTask, false)}
                          className="px-3 py-1.5 text-xs font-medium border border-amber-300 bg-white text-amber-800 rounded hover:bg-amber-50 cursor-pointer"
                        >
                          Request Changes
                        </button>
                      </>
                    )}
                    {selectedTask.recurrence !== 'none' && isTaskClosed(selectedTask.status) && (
                      <button
                        type="button"
                        onClick={() => spawnNextRecurringTask(selectedTask)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-teal-300 bg-teal-50 text-teal-800 rounded hover:bg-teal-100 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Spawn Next {formatStatusLabel(selectedTask.recurrence)} Task
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Multi-Member Assignees */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Assigned Team Members ({selectedTask.assignees?.length || 0})
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeStaff.map((member) => {
                    const assigned = (selectedTask.assignees || []).some((a) => a.staffId === member.id);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => handleToggleTaskAssignee(selectedTask, member)}
                        className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer ${
                          assigned
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {member.name}
                      </button>
                    );
                  })}
                  {activeStaff.length === 0 && (
                    <span className="text-xs text-slate-400">Add staff members to assign.</span>
                  )}
                </div>
              </div>

              {/* Task Dependencies */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  Task Dependencies ({selectedTask.dependsOnTaskIds?.length || 0})
                </div>
                {getIncompleteDependencies(selectedTask).length > 0 && (
                  <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    Completion is locked until prerequisite tasks are completed/approved.
                  </div>
                )}
                <div className="max-h-28 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1">
                  {tasks
                    .filter((t) => t.id !== selectedTask.id)
                    .slice(0, 20)
                    .map((other) => {
                      const linked = (selectedTask.dependsOnTaskIds || []).includes(other.id);
                      const closed = isTaskClosed(other.status);
                      return (
                        <label
                          key={other.id}
                          className="flex items-center justify-between gap-2 text-xs px-2 py-1 hover:bg-slate-50 rounded cursor-pointer"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={linked}
                              onChange={() => handleToggleTaskDependency(selectedTask, other.id)}
                              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                            />
                            <span className={closed ? 'line-through text-slate-400' : 'text-slate-700'}>
                              {other.title} ({other.clientName})
                            </span>
                          </span>
                          <span className={`text-[11px] shrink-0 ${getStatusTextClass(other.status)}`}>
                            {formatStatusLabel(other.status)}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>

              {/* Interactive Checklist */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Workpaper Checklist (
                    {(selectedTask.checklist || []).filter((c) => c.completed).length}/
                    {(selectedTask.checklist || []).length})
                  </div>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {(selectedTask.checklist || []).length === 0 ? (
                    <div className="p-3 text-xs text-slate-400">No checklist items yet.</div>
                  ) : (
                    (selectedTask.checklist || []).map((item) => (
                      <div
                        key={item.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50"
                      >
                        <label className="flex items-start gap-2.5 text-sm cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={item.completed}
                            onChange={() => handleToggleChecklist(selectedTask, item.id)}
                            className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                          />
                          <div>
                            <div className={item.completed ? 'line-through text-slate-400' : 'text-slate-800'}>
                              {item.title}
                            </div>
                            {item.completed && item.completedBy && (
                              <div className="text-[11px] text-slate-400">
                                Checked by {item.completedBy} on {formatDateShort(item.completedAt)}
                              </div>
                            )}
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleRemoveChecklistItem(selectedTask, item.id)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newChecklistItemTitle}
                    onChange={(e) => setNewChecklistItemTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddChecklistItem(selectedTask);
                      }
                    }}
                    placeholder="Add checklist step..."
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddChecklistItem(selectedTask)}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-800 text-white rounded-md hover:bg-slate-900 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* File Attachments */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Working Papers & Attachments ({selectedTask.attachments?.length || 0})
                  </div>
                  <div>
                    <input
                      ref={attachmentInputRef}
                      type="file"
                      className="hidden"
                      onChange={handleAttachmentUpload}
                    />
                    <button
                      type="button"
                      disabled={uploadingAttachment}
                      onClick={() => attachmentInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingAttachment ? 'Uploading...' : 'Attach File'}
                    </button>
                  </div>
                </div>
                {(selectedTask.attachments || []).length === 0 ? (
                  <div className="text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg p-3">
                    No files attached. Upload Excel working papers, draft returns, or computation sheets.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {(selectedTask.attachments || []).map((att) => (
                      <div key={att.id} className="px-3 py-2 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-teal-700 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-800 truncate">{att.name}</div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {formatFileSize(att.fileSize)} · {att.uploadedByName} · {formatDateShort(att.uploadedAt)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => downloadStoredFile(att.storagePath, att.name)}
                            className="p-1 text-slate-500 hover:text-teal-700 cursor-pointer"
                            title="Download"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveAttachment(selectedTask, att.id)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Remove"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Task Comments */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Team Comments ({drawerComments.length})
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto border border-slate-200 rounded-lg p-3 bg-slate-50/40">
                  {loadingComments ? (
                    <div className="text-xs text-slate-400">Loading discussion...</div>
                  ) : drawerComments.length === 0 ? (
                    <div className="text-xs text-slate-400">
                      No comments yet. Leave working notes or review feedback below.
                    </div>
                  ) : (
                    drawerComments.map((c) => (
                      <div key={c.id} className="bg-white border border-slate-200 rounded-md p-2.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                          <span className="font-semibold text-slate-800">{c.authorName}</span>
                          <span className="font-mono">{formatDateTimeShort(c.createdAt)}</span>
                        </div>
                        <p className="text-xs text-slate-700 whitespace-pre-wrap">{c.body}</p>
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={handlePostComment} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newCommentBody}
                    onChange={(e) => setNewCommentBody(e.target.value)}
                    placeholder="Write a comment or handoff note..."
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="submit"
                    disabled={!newCommentBody.trim()}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-teal-700 text-white rounded-md hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Post
                  </button>
                </form>
              </div>
            </div>

            {/* Drawer Footer */}
            <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                Created by {selectedTask.createdByName || currentUserEmail}
              </span>
              <button
                type="button"
                onClick={async () => {
                  const title = selectedTask.title;
                  await onDeleteTask(selectedTask.id);
                  setSelectedTaskId(null);
                  showToast(`Deleted task "${title}".`);
                }}
                className="inline-flex items-center gap-1 text-red-700 hover:text-red-900 font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Task
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
