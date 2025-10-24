import React, { useState, useEffect, useMemo } from 'react';
import {
  Search, Users, DollarSign, Heart, BookOpen, AlertTriangle, Calendar, UserCheck,
  Edit3, Eye, Home, Settings, Plus, Save, X, Trash2, Mail, Lock, EyeOff, Loader2,
  ArrowUpRight, ArrowDownRight, Minus, Award, Trophy
} from 'lucide-react';

// Firestore + Auth helpers
import {
  subscribeStudents,
  createStudent,
  updateStudent,
  deleteStudent,
  onUserChanged,
  login,
  logout,
} from './lib/firebase';

/* =========================================================
   NEW HELPERS (for terms, attendance, engagement)
   ========================================================= */
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const safeInt = (v) => Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : 0;

// Google Drive image helpers (prefer thumbnail endpoint; fall back via onError to download)
const extractDriveId = (url = '') => {
  const m1 = /\/file\/d\/([^/]+)/.exec(url);
  const m2 = /[?&]id=([^&]+)/.exec(url);
  return (m1 && m1[1]) || (m2 && m2[1]) || null;
};

// Primary URL to render for Drive-stored images
const toDriveImage = (url = '') => {
  const id = extractDriveId(url);
  // Drive thumbnail works for "Anyone with the link → Viewer" and is less flaky than uc?export=view
  return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w1000` : url;
};

// If thumbnail fails, try a direct download; if that fails, use an avatar
const driveImgOnError = (e, name = 'Student') => {
  const img = e.currentTarget;
  const src = img.src || '';
  const match = /[?&]id=([^&]+)/.exec(src);
  const id = match && match[1];

  if (id && !img.dataset.triedDownload) {
    img.dataset.triedDownload = '1';
    img.src = `https://drive.google.com/uc?export=download&id=${id}`;
    return;
  }
  if (!img.dataset.fallbackApplied) {
    img.dataset.fallbackApplied = '1';
    img.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=e0e7ff&color=3730a3&size=128&bold=true`;
  }
};


// Clamp to a 0–100 integer percentage from numerator/denominator
const pct100 = (num, den) => {
  const n = safeInt(num), d = safeInt(den);
  if (d <= 0) return null;
  const bounded = Math.max(0, Math.min(d, n));
  return Math.round((bounded / d) * 100);
};

// Tailwind text color based on percentage threshold
const pctTextClass = (p) => {
  if (p == null) return 'text-gray-700';
  return p >= 90 ? 'text-green-600' : p >= 75 ? 'text-yellow-600' : 'text-red-600';
};

// NEW: Tailwind badge colors for attendance thresholds
const pctBadgeClass = (p) => {
  if (p == null) return 'bg-gray-100 text-gray-700';
  return p >= 90 ? 'bg-green-100 text-green-800'
       : p >= 75 ? 'bg-yellow-100 text-yellow-800'
       : 'bg-red-100 text-red-800';
};

function computeAttendance(attendanceByMonth = {}) {
  const monthly = {};
  let totalWorking = 0, totalPresent = 0;

  for (const m of MONTHS) {
    const rec = attendanceByMonth[m];
    const w = safeInt(rec?.workingDays);
    const p = safeInt(rec?.presentDays);
    if (w > 0) {
      const pct = pct100(p, w);
      monthly[m] = pct;
      totalWorking += w;
      totalPresent += Math.max(0, Math.min(p, w));
    }
  }
  const annual = totalWorking > 0 ? pct100(totalPresent, totalWorking) : null;
  return { monthly, annual };
}

function lastTermAverage(academicTerms = []) {
  const valid = (academicTerms || [])
    .map(t => ({ ...t, average: Number(t?.average) }))
    .filter(t => Number.isFinite(t.average));
  if (!valid.length) return null;
  return valid[valid.length - 1].average;
}

const ACADEMIC_STATUSES = {
  LOW: 'Low Academic Performance',
  AVG: 'Average Academic Performance',
  ABOVE: 'Above-Average Academic Performance',
  EXCEL: 'Academic Excellence',
};

function statusFromAverage(avg) {
  if (avg == null) return ACADEMIC_STATUSES.AVG;
  if (avg >= 85) return ACADEMIC_STATUSES.EXCEL;
  if (avg >= 70) return ACADEMIC_STATUSES.ABOVE;
  if (avg >= 50) return ACADEMIC_STATUSES.AVG;
  return ACADEMIC_STATUSES.LOW;
}


// === NEW: helpers for overall academic status + term coloring/trend =========
function overallTermAverage(academicTerms = []) {
  const vals = (academicTerms || [])
    .map((t) => Number(t?.average))
    .filter((n) => Number.isFinite(n));
  if (!vals.length) return null;
  return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}
const statusBadgeClass = (status) => (
  status === ACADEMIC_STATUSES.EXCEL
    ? 'bg-green-100 text-green-800'
    : status === ACADEMIC_STATUSES.ABOVE
    ? 'bg-blue-100 text-blue-800'
    : status === ACADEMIC_STATUSES.AVG
    ? 'bg-yellow-100 text-yellow-800'
    : 'bg-red-100 text-red-800'
);
const termBarColor = (avg) => (
  (avg ?? 0) >= 85
    ? 'bg-green-500'
    : (avg ?? 0) >= 70
    ? 'bg-blue-500'
    : (avg ?? 0) >= 50
    ? 'bg-yellow-500'
    : 'bg-red-500'
);
// Average change per term (considers all entered terms)
const trendDelta = (academicTerms = []) => {
  const vals = (academicTerms || [])
    .map((t) => Number(t?.average))
    .filter((n) => Number.isFinite(n));
  if (vals.length < 2) return null;
  let sum = 0;
  for (let i = 1; i < vals.length; i++) sum += (vals[i] - vals[i - 1]);
  return Math.round(sum / (vals.length - 1));
};
const computedStatusForStudent = (s) =>
  statusFromAverage(overallTermAverage(s?.academicTerms || []));
// Academic % color for the "Overall Academic Performance" number
const academicPctTextClass = (p) => {
  if (p == null) return 'text-gray-700';
  return p >= 85 ? 'text-green-600'
       : p >= 70 ? 'text-blue-600'
       : p >= 50 ? 'text-yellow-600'
       : 'text-red-600';
};

// Auto-gifted if the overall term status is EXCEL (avg >= 85)
const isGiftedByTerms = (s) =>
  statusFromAverage(overallTermAverage(s?.academicTerms || [])) === ACADEMIC_STATUSES.EXCEL;
// ============================================================================

// Reusable pill: "Low Academic Performance (43%)"
const AcademicStatusBadge = ({ avg, size = 'md' }) => {
  const status = statusFromAverage(avg);
  const sizeCls = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm';
  return (
    <span className={`${sizeCls} rounded-full font-medium ${statusBadgeClass(status)}`}>
      {status}{avg != null ? ` (${avg}%)` : ''}
    </span>
  );
};


function engagementPercents(pe = {}) {
  const { meetingsHeld=0, meetingsAttended=0, eventsHeld=0, eventsAttended=0 } = pe;
  const meetingPct = meetingsHeld > 0 ? Math.round((meetingsAttended / meetingsHeld) * 100) : null;
  const eventPct   = eventsHeld > 0 ? Math.round((eventsAttended / eventsHeld) * 100) : null;
  return { meetingPct, eventPct };
}
/* ======================================================= */

// --- shared helpers (module scope) ---
// Parse "Grade 5A" -> { grade: 5, section: 'A' }
const parseClassName = (cls) => {
  if (!cls) return { grade: null, section: null };
  const m = /grade\s*(\d{1,2})\s*-?\s*([A-Z])?/i.exec(String(cls).trim());
  if (!m) return { grade: null, section: null };
  const grade = Number(m[1]);
  const section = m[2] ? m[2].toUpperCase() : null;
  return { grade: Number.isFinite(grade) ? grade : null, section };
};
const SchoolDashboard = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [students, setStudents] = useState([]);
  const [currentView, setCurrentView] = useState('dashboard');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedSubCategory, setSelectedSubCategory] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newStudent, setNewStudent] = useState({});
  const [addStudentStep, setAddStudentStep] = useState(1);
  const [formErrors, setFormErrors] = useState({});

  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // NEW: class browsing state
  const [selectedGrade, setSelectedGrade] = useState(null);      // number (1..13)
  const [selectedSection, setSelectedSection] = useState(undefined); // undefined = not chosen yet, null = "—"

  // Auth state listener
  useEffect(() => {
    const unsub = onUserChanged((user) => {
      setCurrentUser(user ? { name: user.email, role: 'principal' } : null);
    });
    return () => unsub();
  }, []);

  // Firestore subscription (live updates) — only after login
  useEffect(() => {
    if (!currentUser) return;
    const unsub = subscribeStudents(setStudents);
    return () => { if (typeof unsub === 'function') unsub(); };
  }, [currentUser]);

  // Stats
  const stats = useMemo(() => {
    if (!students.length) return {};

    const arr = students;
    const arrLen = (x) => (x || []).length;

    return {
      total: arr.length,
      parentalEmployment: {
        government: arr.filter(s => s.fatherEmployment === 'government' || s.motherEmployment === 'government').length,
        abroad: arr.filter(s => s.fatherEmployment === 'abroad' || s.motherEmployment === 'abroad').length,
        unemployed: arr.filter(s =>
          (s.fatherStatus === 'present' && s.fatherEmployment === 'unemployed') &&
          (s.motherStatus === 'present' && s.motherEmployment === 'unemployed')
        ).length,
      },
      familyStructure: {
        orphans: arr.filter(s => s.guardianType === 'guardian').length,
        singleParent: arr.filter(s =>
          (s.fatherStatus !== 'present' && s.motherStatus === 'present') ||
          (s.fatherStatus === 'present' && s.motherStatus !== 'present')
        ).length,
      },
      engagement: {
        noMeetingAttendance: arr.filter(s => !s.meetingAttendance).length,
        noEventAttendance: arr.filter(s => !s.eventAttendance).length,
      },
      financial: {
        feesPaid: arr.filter(s => s.feeStatus === 'paid').length,
        feesOverdue: arr.filter(s => s.feeStatus === 'overdue').length,
        scholarship: arr.filter(s => s.scholarship).length,
        needSupport: arr.filter(s => s.financialSupport).length,
      },
      specialNeeds: {
        learningDisability: arr.filter(s => s.learningDisability).length,
        behavioralSupport: arr.filter(s => s.behavioralSupport).length,
      },
      medical: {
        hasConditions: arr.filter(s => arrLen(s.medicalConditions) > 0).length,
      },
      performance: {
        poorAttendance: arr.filter(s => (s.attendance ?? 0) < 75).length,
        // Use computed overall academic status from term averages
        lowAcademicPerformance: arr.filter(s => computedStatusForStudent(s) === ACADEMIC_STATUSES.LOW).length,
        averageAcademicPerformance: arr.filter(s => computedStatusForStudent(s) === ACADEMIC_STATUSES.AVG).length,
        aboveAverageAcademicPerformance: arr.filter(s => computedStatusForStudent(s) === ACADEMIC_STATUSES.ABOVE).length,
        academicExcellence: arr.filter(s => computedStatusForStudent(s) === ACADEMIC_STATUSES.EXCEL).length,
        sportsExcellence: arr.filter(s => s.giftedInSports).length,
        otherExceptionalAchievement: arr.filter(s => s.otherExceptionalAchievement).length,
      },
    };
  }, [students]);

  // Category filter
  const getFilteredStudents = (category, subCategory) => {
    switch (category) {
      case 'parentalEmployment':
        switch (subCategory) {
          case 'government': return students.filter(s => s.fatherEmployment === 'government' || s.motherEmployment === 'government');
          case 'abroad': return students.filter(s => s.fatherEmployment === 'abroad' || s.motherEmployment === 'abroad');
          case 'unemployed': return students.filter(s =>
            (s.fatherStatus === 'present' && s.fatherEmployment === 'unemployed') &&
            (s.motherStatus === 'present' && s.motherEmployment === 'unemployed')
          );
          default: return students;
        }
      case 'familyStructure':
        switch (subCategory) {
          case 'orphans': return students.filter(s => s.guardianType === 'guardian');
          case 'singleParent': return students.filter(s =>
            (s.fatherStatus !== 'present' && s.motherStatus === 'present') ||
            (s.fatherStatus === 'present' && s.motherStatus !== 'present')
          );
          default: return students;
        }
      case 'engagement':
        switch (subCategory) {
          case 'noMeetingAttendance': return students.filter(s => !s.meetingAttendance);
          case 'noEventAttendance': return students.filter(s => !s.eventAttendance);
          default: return students;
        }
      case 'financial':
        switch (subCategory) {
          case 'feesPaid': return students.filter(s => s.feeStatus === 'paid');
          case 'feesOverdue': return students.filter(s => s.feeStatus === 'overdue');
          case 'scholarship': return students.filter(s => s.scholarship);
          case 'needSupport': return students.filter(s => s.financialSupport);
          default: return students;
        }
      case 'specialNeeds':
        switch (subCategory) {
          case 'learningDisability': return students.filter(s => s.learningDisability);
          case 'behavioralSupport': return students.filter(s => s.behavioralSupport);
          default: return students;
        }
      case 'medical':
        switch (subCategory) {
          case 'hasConditions': return students.filter(s => (s.medicalConditions || []).length > 0);
          default: return students;
        }
      case 'performance':
        switch (subCategory) {
          case 'poorAttendance': return students.filter(s => (s.attendance ?? 0) < 75);
          case 'lowAcademicPerformance': return students.filter(s => computedStatusForStudent(s) === ACADEMIC_STATUSES.LOW);
          case 'averageAcademicPerformance': return students.filter(s => computedStatusForStudent(s) === ACADEMIC_STATUSES.AVG);
          case 'aboveAverageAcademicPerformance': return students.filter(s => computedStatusForStudent(s) === ACADEMIC_STATUSES.ABOVE);
          case 'academicExcellence': return students.filter(s => computedStatusForStudent(s) === ACADEMIC_STATUSES.EXCEL);
          case 'sportsExcellence': return students.filter(s => s.giftedInSports);
          case 'otherExceptionalAchievement': return students.filter(s => s.otherExceptionalAchievement);
          default: return students;
        }
      default: return students;
    }
  };

  // Search
  const searchResults = useMemo(() => {
    if (!searchTerm) return [];
    return students.filter(student =>
      (student.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (student.registrationNo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (student.indexNumber || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (student.class || '').toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [students, searchTerm]);

  const handleCategoryClick = (category, subCategory) => {
    setSelectedCategory(category);
    setSelectedSubCategory(subCategory);
    setCurrentView('categoryView');
  };

  const handleStudentEdit = (student) => {
    setEditingStudent({ ...student });
    setShowEditModal(true);
  };

  // Save edits to Firestore (UPDATED to derive attendance %, engagement booleans, etc.)
  const handleSaveStudent = async () => {
    try {
      const { annual } = computeAttendance(editingStudent.attendanceByMonth || {});
      const lastAvg = lastTermAverage(editingStudent.academicTerms || []);

      const manualAtt = safeInt(editingStudent.attendance);
      const clampedManualAtt = Math.max(0, Math.min(100, manualAtt));
 
      // auto-derive gifted flag from term averages
      const giftedAuto = isGiftedByTerms(editingStudent);
     
      const payload = {
        ...editingStudent,
        photoUrl: toDriveImage(editingStudent.photoUrl || ''),
        medicalConditions: editingStudent.medicalConditions || [],
        attendance: annual != null ? annual : clampedManualAtt,
        // keep storage in sync so lists/filters work without recomputing
        giftedInEducation: giftedAuto,
        // If you want auto-sync of the dropdown with last-term average, uncomment next line:
        // academicStatus: statusFromAverage(lastAvg),
        ...(editingStudent.parentEngagement ? (() => {
          const { meetingPct, eventPct } = engagementPercents(editingStudent.parentEngagement);
          return {
            meetingAttendance: meetingPct != null && meetingPct >= 50,
            eventAttendance: eventPct != null && eventPct >= 50,
          };
        })() : {})
      };

      await updateStudent(editingStudent.id, payload);
      setShowEditModal(false);
      if (selectedStudent && selectedStudent.id === editingStudent.id) {
        setSelectedStudent(payload);
      }
      setEditingStudent(null);
    } catch (err) {
      alert(`Failed to save: ${err.message}`);
    }
  };

  const handleAddNewStudent = () => {
    setNewStudent({
      registrationNo: '',
      name: '',
      class: 'Grade 1A',
      homePhone: '',
      dob: '',
      address: '',
      photoUrl: '',

      fatherStatus: 'present',
      fatherName: '',
      fatherContact: '',
      motherStatus: 'present',
      motherName: '',
      motherContact: '',
      guardianType: 'parents',
      guardianRelation: '',
      guardianName: '',
      guardianContact: '',

      fatherEmployment: 'unemployed',
      fatherJob: '',
      fatherCountry: '',
      motherEmployment: 'unemployed',
      motherJob: '',
      motherCountry: '',

      meetingAttendance: true, // legacy bool (will still be derived when counts exist)
      eventAttendance: true,

// NEW DEFAULT: start with NO terms; user can add as the year progresses
      academicTerms: [],
      attendanceByMonth: MONTHS.reduce((acc, m) => ({ ...acc, [m]: { workingDays: 0, presentDays: 0 } }), {}),
      parentEngagement: { meetingsHeld: 0, meetingsAttended: 0, eventsHeld: 0, eventsAttended: 0 },

      feeStatus: 'paid',
      scholarship: false,
      financialSupport: false,

      learningDisability: false,
      behavioralSupport: false,

      medicalConditions: [],
      
      giftedInEducation: false,

      giftedInSports: false,
      sportsExcellenceDetails: '',
      otherExceptionalAchievement: false,
      otherExceptionalAchievementDetails: '',
    });
    setShowAddModal(true);
  };

  // Create in Firestore
  const handleSaveNewStudent = async () => {
    const errs = {};
    if (!newStudent.name) errs.name = 'Name is required';
    if (!newStudent.class) errs.class = 'Class is required';
    if (!newStudent.homePhone) errs.homePhone = 'Home telephone number is required';

    // Validate parent/guardian contact info
    const hasParents = newStudent.fatherStatus === 'present' || newStudent.motherStatus === 'present';
    if (hasParents) {
      if (newStudent.fatherStatus === 'present' && !newStudent.fatherName) {
        errs.fatherName = 'Father name is required';
      }
      if (newStudent.fatherStatus === 'present' && !newStudent.fatherContact) {
        errs.fatherContact = 'Father contact is required';
      }
      if (newStudent.motherStatus === 'present' && !newStudent.motherName) {
        errs.motherName = 'Mother name is required';
      }
      if (newStudent.motherStatus === 'present' && !newStudent.motherContact) {
        errs.motherContact = 'Mother contact is required';
      }
    } else {
      if (!newStudent.guardianName) errs.guardianName = 'Guardian name is required';
      if (!newStudent.guardianContact) errs.guardianContact = 'Guardian contact is required';
    }

    setFormErrors(errs);
    if (Object.keys(errs).length) return;

    try {
      const finalStudent = {
        ...newStudent,
        registrationNo: (newStudent.registrationNo || '').trim(),
        photoUrl: toDriveImage(
          newStudent.photoUrl ||
          `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(newStudent.name)}&backgroundColor=b6e3f4,c0aede,d1d4f9`
   ),
      };

      // Derive initial attendance % if months already entered (usually zero at creation)
      const { annual } = computeAttendance(finalStudent.attendanceByMonth || {});
      if (annual != null) finalStudent.attendance = annual;

      // Derive engagement booleans from counts (50% threshold), same as edit
      if (finalStudent.parentEngagement) {
        const { meetingPct, eventPct } = engagementPercents(finalStudent.parentEngagement);
        finalStudent.meetingAttendance = meetingPct != null && meetingPct >= 50;
        finalStudent.eventAttendance   = eventPct   != null && eventPct   >= 50;
      }
      // Auto-set Academic Excellence (Gifted) from terms
      finalStudent.giftedInEducation = isGiftedByTerms(finalStudent);

      // Clamp attendance if not derived from months
      if (finalStudent.attendance != null) {
        const a = safeInt(finalStudent.attendance);
        finalStudent.attendance = Math.max(0, Math.min(100, a));
      }


      await createStudent(finalStudent);
      setShowAddModal(false);
      setNewStudent({});
      setAddStudentStep(1);
      setFormErrors({});
      alert(`Student "${finalStudent.name}" has been added.`);
    } catch (err) {
      alert(`Failed to add student: ${err.message}`);
    }
  };

  const CategoryCard = ({ title, icon: Icon, color, stats: categoryStats, category }) => (
    <div className={`bg-white rounded-lg shadow-md p-6 border-l-4 ${color}`}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
        <Icon className="h-8 w-8 text-gray-600" />
      </div>
      <div className="space-y-2">
        {Object.entries(categoryStats).map(([key, value]) => (
          <div
            key={key}
            className="flex justify-between items-center p-2 hover:bg-gray-50 rounded cursor-pointer transition-colors"
            onClick={() => handleCategoryClick(category, key)}
          >
            <span className="text-sm text-gray-600 capitalize">
              {key.replace(/([A-Z])/g, ' $1').trim()}
            </span>
            <span className="font-semibold text-blue-600">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );

  const StudentCard = ({ student, showActions = true }) => (
    <div className="bg-white rounded-lg shadow-sm border p-4 hover:shadow-md transition-shadow">
      <div className="flex justify-between items-start mb-3">
        <div>
          <h4 className="font-semibold text-gray-900">{student.name}</h4>
          <div className="text-sm text-gray-600 space-y-1">
            <p>Index: {student.indexNumber || '—'}</p>
            <p>Class: {student.class}</p>
            <p>Home Phone: {student.homePhone || student.contact || '—'}</p>
          </div>
        </div>
        {showActions && (
          <div className="flex space-x-2">
            <button
              onClick={() => setSelectedStudent(student)}
              className="p-2 text-blue-600 hover:bg-blue-50 rounded"
              title="View"
              aria-label={`View ${student.name || 'student'}`}
            >
              <Eye className="h-4 w-4" />
            </button>
            <button
              onClick={() => handleStudentEdit(student)}
              className="p-2 text-green-600 hover:bg-green-50 rounded"
              title="Edit"
              aria-label={`Edit ${student.name || 'student'}`}
            >
              <Edit3 className="h-4 w-4" />
            </button>
            <button
              onClick={async () => {
                if (confirm(`Delete ${student.name}?`)) {
                  try { await deleteStudent(student.id); }
                  catch (err) { alert(`Failed to delete: ${err.message}`); }
                }
              }}
              className="p-2 text-red-600 hover:bg-red-50 rounded"
              title="Delete"
              aria-label={`Delete ${student.name || 'student'}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {student.scholarship && (
          <span className="px-2 py-1 bg-green-100 text-green-800 text-xs rounded">Scholarship</span>
        )}
        {student.feeStatus === 'overdue' && (
          <span className="px-2 py-1 bg-red-100 text-red-800 text-xs rounded">Fees Overdue</span>
        )}
        {student.learningDisability && (
          <span className="px-2 py-1 bg-orange-100 text-orange-800 text-xs rounded">Learning Support</span>
        )}
        {student.behavioralSupport && (
          <span className="px-2 py-1 bg-purple-100 text-purple-800 text-xs rounded">Behavioral Support</span>
        )}
        {(student.medicalConditions || []).length > 0 && (
          <span className="px-2 py-1 bg-pink-100 text-pink-800 text-xs rounded">Medical</span>
        )}
        {student.giftedInSports && (
          <span className="px-2 py-1 bg-blue-100 text-blue-800 text-xs rounded">Sports Excellence</span>
        )}
        {(isGiftedByTerms(student) || student.giftedInEducation) && (
          <span className="px-2 py-1 bg-yellow-100 text-yellow-800 text-xs rounded">Academic Excellence</span>
        )}
        {student.otherExceptionalAchievement && (
          <span className="px-2 py-1 bg-indigo-100 text-indigo-800 text-xs rounded">Other Exceptional Achievement</span>
        )}
      </div>
    </div>
  );

  // === HELPERS + GROUPED GRID ===============================================



  // Group students by class, sort groups by grade then section; sort students by name
  const groupStudentsByClass = (list = []) => {
    const map = new Map();
    for (const s of list) {
      const { grade, section } = parseClassName(s.class);
      const assigned = grade !== null;
      const label = assigned ? `Grade ${grade}${section ?? ''}` : 'Unassigned';
      const sortKey =
        assigned
          ? `${String(grade).padStart(2, '0')}-${section ?? ''}`
          : 'zz-UNASSIGNED';
      if (!map.has(sortKey)) {
        map.set(sortKey, { key: sortKey, grade, section, label, students: [] });
      }
      map.get(sortKey).students.push(s);
    }
    const groups = [...map.values()];
    groups.sort((a, b) => {
      const ga = a.grade ?? 9999;
      const gb = b.grade ?? 9999;
      if (ga !== gb) return ga - gb;
      const sa = a.section ?? 'Z';
      const sb = b.section ?? 'Z';
      return sa.localeCompare(sb);
    });
    for (const g of groups) g.students.sort((x, y) => (x.name || '').localeCompare(y.name || ''));
    return groups;
  };

  const GroupedStudentGrid = ({ students }) => {
    const groups = useMemo(() => groupStudentsByClass(students || []), [students]);
    if (!students || students.length === 0) {
      return <div className="text-sm text-gray-500 italic">No students to display.</div>;
    }
    return (
      <div className="space-y-8">
        {groups.map((g) => (
          <section key={g.key}>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-base font-semibold text-gray-800">{g.label}</h4>
              <span className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-700">
                {g.students.length} {g.students.length === 1 ? 'student' : 'students'}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {g.students.map((s) => (
                <StudentCard key={s.id} student={s} />
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  };

  // Build class hierarchy: [{grade, total, sections: Map<section, count>}...]
  const buildClassHierarchy = (list = []) => {
    const byGrade = new Map();
    for (const s of list) {
      const { grade, section } = parseClassName(s.class);
      if (grade == null) continue;
      if (!byGrade.has(grade)) byGrade.set(grade, { grade, total: 0, sections: new Map() });
      const g = byGrade.get(grade);
      g.total += 1;
      const sec = section ?? '—';
      g.sections.set(sec, (g.sections.get(sec) || 0) + 1);
    }
    const arr = [...byGrade.values()];
    arr.sort((a, b) => a.grade - b.grade);
    return arr;
  };

  // Dashboard card: Students by Class (click grade -> drill in)
  const ClassHierarchyCard = ({ students, onSelectGrade }) => {
    const data = useMemo(() => buildClassHierarchy(students), [students]);
    return (
      <div className="bg-white rounded-lg shadow-md p-6 border-l-4 border-sky-500">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-gray-800">Students by Class</h3>
          <BookOpen className="h-8 w-8 text-gray-600" />
        </div>
        {data.length === 0 ? (
          <div className="text-sm text-gray-500">No classes found.</div>
        ) : (
          <div className="space-y-2">
            {data.map((g) => {
              const sectionList = [...g.sections.keys()].sort().join(', ');
              return (
                <div
                  key={g.grade}
                  className="flex justify-between items-center p-2 hover:bg-gray-50 rounded cursor-pointer transition-colors"
                  onClick={() => onSelectGrade(g.grade)}
                  title={`View Grade ${g.grade} sections`}
                >
                  <span className="text-sm text-gray-700">
                    <span className="font-medium">Grade {g.grade}</span>
                    <span className="ml-2 text-xs text-gray-500">[{sectionList}]</span>
                  </span>
                  <span className="font-semibold text-blue-600">{g.total}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // -------- Login screen (if not authenticated) --------
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-slate-100 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-5xl grid md:grid-cols-2 gap-8 items-stretch">
          {/* Brand / Left side */}
          <div className="hidden md:flex relative overflow-hidden rounded-2xl border bg-white shadow-sm">
            <div className="absolute inset-0 bg-gradient-to-br from-indigo-50 via-blue-50 to-sky-50" />
            <div className="relative p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center space-x-3">
                  <img
                    src="/school-logo.png"
                    alt="School logo"
                    className="h-11 w-11 rounded-xl object-contain border border-indigo-200 bg-white"
                  />
                  <div>
                    <h1 className="text-xl font-bold text-slate-900">Hewavitharana Maha Vidyalaya</h1>
                    <p className="text-sm text-slate-600">Admin & Staff Portal</p>
                  </div>
                </div>

                 <div className="mt-8 space-y-4">
                  <h2 className="text-2xl font-semibold text-slate-900">Welcome back 👋</h2>
                  <p className="text-slate-600 leading-relaxed">
                    Sign in to access your dashboard, manage students, and view school insights.
                  </p>
                </div>
              </div>

               {/* Hero Image (optional) */}
<div className="mt-10 overflow-hidden rounded-xl border shadow-sm">
  <img
    src="/school-hero.jpg"
    alt="School campus"
    className="w-full h-40 object-cover"
    loading="lazy"
  />
</div>

              <div className="mt-10 text-xs text-slate-500">
                © {new Date().getFullYear()} Your School. All rights reserved.
              </div>
            </div>
          </div>

          {/* Form / Right side */}
          <form
            className="rounded-2xl border bg-white shadow-sm p-6 md:p-8"
            onSubmit={async (e) => {
              e.preventDefault();
              setAuthError('');
              setAuthLoading(true);
              const email = e.currentTarget.email.value.trim();
              const password = e.currentTarget.password.value;
              try {
                await login(email, password);
              } catch (err) {
                setAuthError(err?.message || 'Unable to sign in. Please try again.');
                } finally {
                  // If onUserChanged switches the view immediately, this unmounts anyway.
                  setAuthLoading(false);
              }
            }}
          >
            <div className="mb-6">
              <h2 className="text-2xl font-semibold text-slate-900">Sign in</h2>
              <p className="mt-1 text-sm text-slate-600">
                Use your school email and password to continue.
              </p>
            </div>

            {authError ? (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {authError}
              </div>
            ) : null}

            {/* Email */}
            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="email">
              Email
            </label>
            <div className="mb-4 relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="username"
                className="w-full pl-10 pr-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                placeholder="you@school.lk"
              />
            </div>

            {/* Password */}
            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="password">
              Password
            </label>
            <div className="mb-3 relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                className="w-full pl-10 pr-10 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-600"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
              </button>
            </div>

            {/* Helpers */}
            <div className="mb-6 flex items-center justify-between text-sm">
              <label className="inline-flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  defaultChecked
                />
                Remember me
              </label>
              <button
                type="button"
                className="text-indigo-600 hover:text-indigo-700"
                onClick={() => alert('Please contact your administrator to reset your password.')}
              >
                Forgot password?
              </button>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={authLoading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-70"
            >
              {authLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
              {authLoading ? 'Signing in…' : 'Sign in'}
            </button>

            {/* Divider */}
            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-xs text-slate-500">or</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            {/* Secondary actions */}
            <div className="grid grid-cols-1 gap-3">
              <button
                type="button"
                onClick={() => alert('Single Sign-On can be configured later.')}
                className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-slate-700 hover:bg-slate-50"
              >
                Continue with SSO
              </button>
            </div>

            {/* Footer note */}
            <p className="mt-6 text-xs text-slate-500">
              By signing in, you agree to our{' '}
              <a className="text-indigo-600 hover:text-indigo-700" href="#" onClick={(e)=>e.preventDefault()}>
                Terms
              </a>{' '}
              and{' '}
              <a className="text-indigo-600 hover:text-indigo-700" href="#" onClick={(e)=>e.preventDefault()}>
                Privacy Policy
              </a>.
            </p>
          </form>
        </div>
      </div>
    );
  }

  // -------- Main app --------
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white shadow-sm border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="flex items-center">
              <img
                src="/school-logo.png"
                alt="School logo"
                className="h-8 w-8 mr-3 rounded object-contain border border-blue-200"
                loading="lazy"
              />
              <h1 className="text-xl font-bold text-gray-900">Hewavitharana Maha Vidyalaya</h1>
            </div>

            <nav className="flex space-x-4">
              <button
                onClick={() => setCurrentView('dashboard')}
                className={`px-3 py-2 rounded-md text-sm font-medium ${
                  currentView === 'dashboard'
                    ? 'bg-blue-100 text-blue-700'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                <Home className="h-4 w-4 inline mr-1" />
                Dashboard
              </button>
              <button
                onClick={() => setCurrentView('search')}
                className={`px-3 py-2 rounded-md text-sm font-medium ${
                  currentView === 'search'
                    ? 'bg-blue-100 text-blue-700'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                <Search className="h-4 w-4 inline mr-1" />
                Search Students
              </button>
            </nav>

            <div className="flex items-center space-x-2">
              <button
                onClick={handleAddNewStudent}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center text-sm"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add New Student
              </button>
              <button onClick={logout} className="p-2 text-gray-400 hover:text-gray-600" aria-label="Logout">Logout</button>
              <button className="p-2 text-gray-400 hover:text-gray-600" aria-label="Settings">
                <Settings className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {currentView === 'dashboard' && (
          <div>
            {/* Overview Stats */}
            <div className="mb-8">
              <h2 className="text-2xl font-bold text-gray-900 mb-6">School Overview</h2>
              <div className="bg-white rounded-lg shadow-md p-6 mb-6">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="text-center">
                    <div className="text-3xl font-bold text-blue-600">{stats.total || 0}</div>
                    <div className="text-sm text-gray-600">Total Students</div>
                  </div>
                  <div className="text-center">
                    <div className="text-3xl font-bold text-green-600">{stats.financial?.feesPaid || 0}</div>
                    <div className="text-sm text-gray-600">Fees Paid</div>
                  </div>
                  <div className="text-center">
                    <div className="text-3xl font-bold text-red-600">{stats.financial?.feesOverdue || 0}</div>
                    <div className="text-sm text-gray-600">Fees Overdue</div>
                  </div>
                  <div className="text-center">
                    <div className="text-3xl font-bold text-purple-600">{stats.financial?.scholarship || 0}</div>
                    <div className="text-sm text-gray-600">Scholarship Students</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Category Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <CategoryCard
                title="Parental Employment"
                icon={Users}
                color="border-blue-500"
                stats={stats.parentalEmployment || {}}
                category="parentalEmployment"
              />
              <CategoryCard
                title="Family Structure"
                icon={Heart}
                color="border-pink-500"
                stats={stats.familyStructure || {}}
                category="familyStructure"
              />
              <CategoryCard
                title="Parent Engagement"
                icon={Calendar}
                color="border-green-500"
                stats={stats.engagement || {}}
                category="engagement"
              />
              <CategoryCard
                title="Financial Tracking"
                icon={DollarSign}
                color="border-yellow-500"
                stats={stats.financial || {}}
                category="financial"
              />
              <CategoryCard
                title="Special Needs"
                icon={UserCheck}
                color="border-purple-500"
                stats={stats.specialNeeds || {}}
                category="specialNeeds"
              />
              <CategoryCard
                title="Medical Information"
                icon={AlertTriangle}
                color="border-red-500"
                stats={stats.medical || {}}
                category="medical"
              />
            </div>

            {/* Performance Section */}
            <div className="mt-6">
              <CategoryCard
                title="Performance Status"
                icon={BookOpen}
                color="border-indigo-500"
                stats={stats.performance || {}}
                category="performance"
              />
            </div>

            {/* NEW: Students by Class (summary card with drill-in) */}
            <div className="mt-10">
              <ClassHierarchyCard
                students={students}
                onSelectGrade={(grade) => {
                  setSelectedGrade(grade);
                  setSelectedSection(undefined); // not chosen yet
                  setCurrentView('classBrowse');
                }}
              />
            </div>
          </div>
        )}

        {currentView === 'search' && (
          <div>
            <h2 className="text-2xl font-bold text-gray-900 mb-6">Search Students</h2>

            {/* Search Bar */}
            <div className="bg-white rounded-lg shadow-md p-6 mb-6">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
                <input
                  type="text"
                  placeholder="Search by name, index number, or class..."
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>

            {/* Search Results -> Grouped grid */}
            {searchTerm && (
              <div className="bg-white rounded-lg shadow-md p-6">
                <h3 className="text-lg font-semibold mb-4">
                  Search Results ({searchResults.length} found)
                </h3>
                <GroupedStudentGrid students={searchResults} />
              </div>
            )}
          </div>
        )}

        {currentView === 'categoryView' && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <button
                  onClick={() => setCurrentView('dashboard')}
                  className="text-blue-600 hover:text-blue-800 mb-2"
                >
                  ← Back to Dashboard
                </button>
                <h2 className="text-2xl font-bold text-gray-900 capitalize">
                  {selectedCategory.replace(/([A-Z])/g, ' $1').trim()} - {selectedSubCategory.replace(/([A-Z])/g, ' $1').trim()}
                </h2>
              </div>
            </div>

            {/* Category View -> Grouped grid */}
            <div className="bg-white rounded-lg shadow-md p-6">
              <GroupedStudentGrid
                students={getFilteredStudents(selectedCategory, selectedSubCategory)}
              />
            </div>
          </div>
        )}

        {/* NEW: Class browser (grade -> section -> students) */}
        {currentView === 'classBrowse' && (
  <div>
    <div className="flex items-center justify-between mb-6">
      <div>
        <button
          onClick={() => {
            setCurrentView('dashboard');
            setSelectedGrade(null);
            setSelectedSection(undefined);
          }}
          className="text-blue-600 hover:text-blue-800 mb-2"
        >
          ← Back to Dashboard
        </button>
        <h2 className="text-2xl font-bold text-gray-900">Browse by Class</h2>
        {selectedGrade ? <p className="text-gray-600">Grade {selectedGrade}</p> : null}
      </div>
    </div>

    {/* If no section chosen yet, show section picker */}
    {selectedGrade && selectedSection === undefined && (
      <div className="bg-white rounded-lg shadow-md p-6">
        <h3 className="text-lg font-semibold mb-4">Choose a section</h3>
        <SectionPicker
          students={students}
          grade={selectedGrade}
          onPick={(sec) => setSelectedSection(sec)} // sec is 'A'|'B'|... or null for "—"
        />
      </div>
    )}

    {/* After user picks a section (including "—"), show students */}
    {selectedGrade && selectedSection !== undefined && (
      <div className="bg-white rounded-lg shadow-md p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">
            Grade {selectedGrade}{selectedSection || ''}
          </h3>
          <button
            onClick={() => setSelectedSection(undefined)}
            className="text-sm text-blue-600 hover:text-blue-800"
          >
            ← Choose another section
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {students
            .filter((s) => {
              const p = parseClassName(s.class);
              if (p.grade !== selectedGrade) return false;
              // If selectedSection is null => show students with no letter
              return selectedSection === null
                ? p.section == null
                : p.section === selectedSection;
            })
            .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
            .map((s) => (
              <StudentCard key={s.id} student={s} />
            ))}
        </div>
      </div>
    )}
  </div>
)}

      </main>
      {/* --- end of Main Content --- */}



      {/* Student Profile Modal */}
      {selectedStudent && (
  <div
    className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50"
    onClick={() => setSelectedStudent(null)}
  >
    <div
      className="bg-white rounded-lg shadow-xl max-w-6xl w-full max-h-[90vh] overflow-y-auto"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="p-6">
        <div className="flex justify-between items-start mb-6">
          <div className="flex items-start space-x-6">
            {/* Student Photo */}
            <div className="flex-shrink-0">
              <div className="w-32 h-32 rounded-lg overflow-hidden border-4 border-blue-100 shadow-lg">
                <img
                  src={toDriveImage(selectedStudent.photoUrl || '')}
                  alt={`${selectedStudent.name || 'Student'} photo`}
                  className="w-full h-full object-cover"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
   onError={(e)=>driveImgOnError(e, selectedStudent.name)}
                />
              </div>
            </div>

            {/* Student Basic Info */}
            <div className="flex-1">
              <button
                onClick={() => setSelectedStudent(null)}
                className="text-blue-600 hover:text-blue-800 mb-3 flex items-center text-sm"
              >
                ← Back
              </button>
              <h3 className="text-3xl font-bold text-gray-900 mb-2">{selectedStudent.name || 'Unnamed Student'}</h3>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-gray-600">Index Number:</span>
                  <span className="ml-2 font-semibold text-gray-900">{selectedStudent.indexNumber || '—'}</span>
                </div>
                <div>
   <span className="text-gray-600">Registration Number:</span>
   <span className="ml-2 font-semibold text-gray-900">{selectedStudent.registrationNo || '—'}</span>
 </div>
                <div>
                  <span className="text-gray-600">Class:</span>
                  <span className="ml-2 font-semibold text-blue-600">{selectedStudent.class || '—'}</span>
                </div>
                <div>
                  <span className="text-gray-600">Date of Birth:</span>
                  <span className="ml-2 font-semibold text-gray-900">
                    {selectedStudent.dob
                      ? new Date(selectedStudent.dob).toString() !== 'Invalid Date'
                        ? new Date(selectedStudent.dob).toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' })
                        : 'Not provided'
                      : 'Not provided'}
                  </span>
                </div>
                <div>
                  <span className="text-gray-600">Age:</span>
                  <span className="ml-2 font-semibold text-gray-900">
                    {selectedStudent.dob && new Date(selectedStudent.dob).toString() !== 'Invalid Date'
                      ? `${Math.floor((Date.now() - new Date(selectedStudent.dob).getTime()) / (365.25 * 24 * 60 * 60 * 1000))} years`
                      : 'N/A'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <button
            onClick={() => setSelectedStudent(null)}
            className="text-gray-400 hover:text-gray-600 flex-shrink-0"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Quick Status Overview */}
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 p-4 rounded-lg mb-6">
          <h4 className="font-semibold text-gray-900 mb-3">Quick Status Overview</h4>
          <div className="flex flex-wrap gap-2">
            {(() => {
              const avg = overallTermAverage(selectedStudent.academicTerms || []);
              return <AcademicStatusBadge avg={avg} />;
            })()}


            <span className={`px-3 py-1 rounded-full text-sm font-medium ${
              (selectedStudent.attendance ?? 0) >= 90 ? 'bg-green-100 text-green-800'
              : (selectedStudent.attendance ?? 0) >= 75 ? 'bg-yellow-100 text-yellow-800'
              : 'bg-red-100 text-red-800'
            }`}>
              {(selectedStudent.attendance ?? 0)}% Attendance
            </span>

            <span className={`px-3 py-1 rounded-full text-sm font-medium ${
              selectedStudent.feeStatus === 'paid' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
            }`}>
              Fees {selectedStudent.feeStatus === 'paid' ? 'Paid' : 'Overdue'}
            </span>

            {selectedStudent.scholarship && (
              <span className="px-3 py-1 bg-purple-100 text-purple-800 rounded-full text-sm font-medium">Scholarship Student</span>
            )}
            {selectedStudent.giftedInEducation && (
              <span className="px-3 py-1 bg-yellow-100 text-yellow-800 rounded-full text-sm font-medium">Academic Excellence (Gifted)</span>
            )}
            {selectedStudent.giftedInSports && (
              <span className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-sm font-medium">Sports Excellence</span>
            )}
            {selectedStudent.otherExceptionalAchievement && (
              <span className="px-3 py-1 bg-indigo-100 text-indigo-800 rounded-full text-sm font-medium">Other Exceptional Achievement</span>
            )}
            {selectedStudent.learningDisability && (
              <span className="px-3 py-1 bg-orange-100 text-orange-800 rounded-full text-sm font-medium">Learning Support Needed</span>
            )}
            {selectedStudent.behavioralSupport && (
              <span className="px-3 py-1 bg-purple-100 text-purple-800 rounded-full text-sm font-medium">Behavioral Support Needed</span>
            )}
            {(selectedStudent.medicalConditions || []).length > 0 && (
              <span className="px-3 py-1 bg-pink-100 text-pink-800 rounded-full text-sm font-medium">Medical Conditions</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Contact & Address */}
          <div className="bg-gray-50 p-5 rounded-lg">
            <h4 className="font-semibold text-gray-900 mb-4 flex items-center">
              <Users className="h-5 w-5 mr-2 text-blue-600" />
              Contact & Address Information
            </h4>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="font-medium text-gray-700">Home Telephone:</span>
                <span className="text-gray-900">{selectedStudent.homePhone || selectedStudent.contact || '—'}</span>
              </div>

              {selectedStudent.fatherStatus === 'present' && selectedStudent.fatherName && (
                <>
                  <div className="flex justify-between">
                    <span className="font-medium text-gray-700">Father's Name:</span>
                    <span className="text-gray-900">{selectedStudent.fatherName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-medium text-gray-700">Father's Contact:</span>
                    <span className="text-gray-900">{selectedStudent.fatherContact || '—'}</span>
                  </div>
                </>
              )}

              {selectedStudent.motherStatus === 'present' && selectedStudent.motherName && (
                <>
                  <div className="flex justify-between">
                    <span className="font-medium text-gray-700">Mother's Name:</span>
                    <span className="text-gray-900">{selectedStudent.motherName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-medium text-gray-700">Mother's Contact:</span>
                    <span className="text-gray-900">{selectedStudent.motherContact || '—'}</span>
                  </div>
                </>
              )}

              {selectedStudent.guardianType === 'guardian' && selectedStudent.guardianName && (
                <>
                  <div className="flex justify-between">
                    <span className="font-medium text-gray-700">Guardian's Name:</span>
                    <span className="text-gray-900">{selectedStudent.guardianName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-medium text-gray-700">Guardian's Contact:</span>
                    <span className="text-gray-900">{selectedStudent.guardianContact || '—'}</span>
                  </div>
                </>
              )}

              <div className="flex flex-col">
                <span className="font-medium text-gray-700 mb-1">Home Address:</span>
                <span className="text-gray-900 text-xs bg-white p-2 rounded border">{selectedStudent.address || 'Not provided'}</span>
              </div>
            </div>
          </div>

          {/* Family Structure */}
          <div className="bg-gray-50 p-5 rounded-lg">
            <h4 className="font-semibold text-gray-900 mb-4 flex items-center">
              <Heart className="h-5 w-5 mr-2 text-pink-600" />
              Family Structure
            </h4>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="font-medium text-gray-700">Father Status:</span>
                <span className={`px-2 py-1 rounded text-xs ${
                  selectedStudent.fatherStatus === 'present' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                }`}>
                  {selectedStudent.fatherStatus || '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-medium text-gray-700">Mother Status:</span>
                <span className={`px-2 py-1 rounded text-xs ${
                  selectedStudent.motherStatus === 'present' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                }`}>
                  {selectedStudent.motherStatus || '—'}
                </span>
              </div>
              {selectedStudent.guardianType === 'guardian' && (
                <div className="border-t pt-2 mt-2">
                  <span className="font-medium text-gray-700 block mb-1">Guardian Information:</span>
                  <div className="bg-white p-2 rounded border">
                    <p className="font-medium">{selectedStudent.guardianName || '—'}</p>
                    <p className="text-xs text-gray-600">Relationship: {selectedStudent.guardianRelation || '—'}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Parental Employment */}
          <div className="bg-gray-50 p-5 rounded-lg">
            <h4 className="font-semibold text-gray-900 mb-4 flex items-center">
              <DollarSign className="h-5 w-5 mr-2 text-green-600" />
              Parental Employment
            </h4>
            <div className="space-y-4 text-sm">
              {selectedStudent.fatherStatus === 'present' && (
                <div className="bg-white p-3 rounded border">
                  <h5 className="font-medium text-gray-800 mb-2">Father's Employment</h5>
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <span className="text-gray-600">Employment Type:</span>
                      <span className={`px-2 py-1 rounded text-xs capitalize ${
                        selectedStudent.fatherEmployment === 'government' ? 'bg-blue-100 text-blue-800'
                        : selectedStudent.fatherEmployment === 'abroad' ? 'bg-purple-100 text-purple-800'
                        : selectedStudent.fatherEmployment === 'private' ? 'bg-gray-100 text-gray-800'
                        : 'bg-red-100 text-red-800'
                      }`}>
                        {selectedStudent.fatherEmployment || 'unemployed'}
                      </span>
                    </div>
                    {selectedStudent.fatherJob && (
                      <div className="flex justify-between">
                        <span className="text-gray-600">Job Title:</span>
                        <span className="font-medium">{selectedStudent.fatherJob}</span>
                      </div>
                    )}
                    {selectedStudent.fatherCountry && (
                      <div className="flex justify-between">
                        <span className="text-gray-600">Country:</span>
                        <span className="font-medium">{selectedStudent.fatherCountry}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {selectedStudent.motherStatus === 'present' && (
                <div className="bg-white p-3 rounded border">
                  <h5 className="font-medium text-gray-800 mb-2">Mother's Employment</h5>
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <span className="text-gray-600">Employment Type:</span>
                      <span className={`px-2 py-1 rounded text-xs capitalize ${
                        selectedStudent.motherEmployment === 'government' ? 'bg-blue-100 text-blue-800'
                        : selectedStudent.motherEmployment === 'abroad' ? 'bg-purple-100 text-purple-800'
                        : selectedStudent.motherEmployment === 'private' ? 'bg-gray-100 text-gray-800'
                        : 'bg-red-100 text-red-800'
                      }`}>
                        {selectedStudent.motherEmployment || 'unemployed'}
                      </span>
                    </div>
                    {selectedStudent.motherJob && (
                      <div className="flex justify-between">
                        <span className="text-gray-600">Job Title:</span>
                        <span className="font-medium">{selectedStudent.motherJob}</span>
                      </div>
                    )}
                    {selectedStudent.motherCountry && (
                      <div className="flex justify-between">
                        <span className="text-gray-600">Country:</span>
                        <span className="font-medium">{selectedStudent.motherCountry}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Financial Status */}
          <div className="bg-gray-50 p-5 rounded-lg">
            <h4 className="font-semibold text-gray-900 mb-4 flex items-center">
              <DollarSign className="h-5 w-5 mr-2 text-yellow-600" />
              Financial Status
            </h4>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between items-center">
                <span className="font-medium text-gray-700">Fee Status:</span>
                <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                  selectedStudent.feeStatus === 'paid' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                }`}>
                  {selectedStudent.feeStatus === 'paid' ? 'Paid' : 'Overdue'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-medium text-gray-700">Scholarship Student:</span>
                <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                  selectedStudent.scholarship ? 'bg-purple-100 text-purple-800' : 'bg-gray-100 text-gray-800'
                }`}>
                  {selectedStudent.scholarship ? 'Yes' : 'No'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-medium text-gray-700">Financial Support Needed:</span>
                <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                  selectedStudent.financialSupport ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'
                }`}>
                  {selectedStudent.financialSupport ? 'Yes' : 'No'}
                </span>
              </div>
            </div>
          </div>

          {/* Parent Engagement (Percentages) */}
          <div className="bg-gray-50 p-5 rounded-lg">
            <h4 className="font-semibold text-gray-900 mb-4 flex items-center">
              <Calendar className="h-5 w-5 mr-2 text-green-600" />
              Parent Engagement
            </h4>
            {(() => {
              const { meetingPct, eventPct } = engagementPercents(selectedStudent.parentEngagement || {});
              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                  <div className="flex items-center justify-between bg-green-50 border border-green-100 rounded px-3 py-2">
                    <span>Parent Meeting Attendance</span>
                    <span className="font-semibold">{meetingPct == null ? '—' : `${meetingPct}%`}</span>
                  </div>
                  <div className="flex items-center justify-between bg-blue-50 border border-blue-100 rounded px-3 py-2">
                    <span>School Event Attendance</span>
                    <span className="font-semibold">{eventPct == null ? '—' : `${eventPct}%`}</span>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Special Needs & Medical */}
          <div className="bg-gray-50 p-5 rounded-lg">
            <h4 className="font-semibold text-gray-900 mb-4 flex items-center">
              <AlertTriangle className="h-5 w-5 mr-2 text-orange-600" />
              Special Needs & Medical
            </h4>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between items-center">
                <span className="font-medium text-gray-700">Learning Disability:</span>
                <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                  selectedStudent.learningDisability ? 'bg-orange-100 text-orange-800' : 'bg-green-100 text-green-800'
                }`}>
                  {selectedStudent.learningDisability ? 'Needs Support' : 'No Issues'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-medium text-gray-700">Behavioral Support:</span>
                <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                  selectedStudent.behavioralSupport ? 'bg-purple-100 text-purple-800' : 'bg-green-100 text-green-800'
                }`}>
                  {selectedStudent.behavioralSupport ? 'Needs Support' : 'No Issues'}
                </span>
              </div>
              <div className="border-t pt-3 mt-3">
                <span className="font-medium text-gray-700 block mb-2">Medical Conditions:</span>
                {(selectedStudent.medicalConditions || []).length > 0 ? (
                  <div className="bg-white p-2 rounded border">
                    {(selectedStudent.medicalConditions || []).map((condition, index) => (
                      <span key={index} className="inline-block bg-pink-100 text-pink-800 px-2 py-1 rounded text-xs mr-2 mb-1">
                        {condition}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-gray-500 italic">No medical conditions reported</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Performance - Full Width + Academic Progress + Attendance */}
        <div className="mt-6 bg-gradient-to-r from-indigo-50 to-blue-50 p-5 rounded-lg">
          <h4 className="font-semibold text-gray-900 mb-4 flex items-center">
            <BookOpen className="h-5 w-5 mr-2 text-indigo-600" />
            Academic Performance & Excellence
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">


            <div className="bg-white p-4 rounded-lg border">
              <h5 className="font-medium text-gray-800 mb-3">Excellence Areas</h5>
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">Academic Excellence :</span>
                  {(() => {
                    const gifted = isGiftedByTerms(selectedStudent) || selectedStudent.giftedInEducation;
                    return (
                      <span className={`px-2 py-1 rounded text-xs font-medium ${
                        gifted ? 'bg-indigo-100 text-indigo-800' : 'bg-gray-100 text-gray-600'
                      }`}>
                        {gifted ? 'Yes' : 'No'}
                      </span>
                    );
                  })()}
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">Sports Excellence:</span>
                  <span className={`px-2 py-1 rounded text-xs font-medium ${
                    selectedStudent.giftedInSports ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-600'
                  }`}>
                    {selectedStudent.giftedInSports ? 'Yes' : 'No'}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">Other Exceptional Achievement:</span>
                  <span className={`px-2 py-1 rounded text-xs font-medium ${
                    selectedStudent.otherExceptionalAchievement ? 'bg-indigo-100 text-indigo-800' : 'bg-gray-100 text-gray-600'
                  }`}>
                    {selectedStudent.otherExceptionalAchievement ? 'Yes' : 'No'}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-lg border">
              <h5 className="font-medium text-gray-800 mb-3">Overall Summary</h5>
              <div className="space-y-2">
                {(() => {
                  const exceptional =
                    isGiftedByTerms(selectedStudent) ||
                    selectedStudent.giftedInEducation ||
                    selectedStudent.giftedInSports ||
                    selectedStudent.otherExceptionalAchievement;
                  if (exceptional) {
                    const badges = [];
                    if (isGiftedByTerms(selectedStudent) || selectedStudent.giftedInEducation) {
                      badges.push({ label: 'Academic Excellence', cls: 'bg-yellow-100 text-yellow-800' });
                    }
                    if (selectedStudent.giftedInSports) {
                      badges.push({ label: 'Sports Excellence', cls: 'bg-blue-100 text-blue-800' });
                    }
                    if (selectedStudent.otherExceptionalAchievement) {
                      badges.push({ label: 'Other Exceptional Achievement', cls: 'bg-indigo-100 text-indigo-800' });
                    }
                    return (
                      <div>
                        <div className="text-green-600 font-medium text-sm">⭐ Exceptional Student</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {badges.map(b => (
                            <span key={b.label} className={`px-2 py-0.5 rounded-full text-xs font-medium ${b.cls}`}>
                              {b.label}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  }
                  // otherwise fall back to the prior tiered academic summary
                  const avg = overallTermAverage(selectedStudent.academicTerms || []);
                  const st = statusFromAverage(avg);
                  if (st === ACADEMIC_STATUSES.EXCEL) {
                    return <div className="text-blue-600 font-medium text-sm">🎓 High Achiever</div>;
                  }
                  if (st === ACADEMIC_STATUSES.ABOVE) {
                    return <div className="text-green-600 font-medium text-sm">📚 Good Student</div>;
                  }
                  if (st === ACADEMIC_STATUSES.AVG) {
                    return <div className="text-yellow-600 font-medium text-sm">📖 Average Student</div>;
                  }
                  return <div className="text-red-600 font-medium text-sm">📝 Needs Support</div>;
                })()}

                {(selectedStudent.learningDisability || selectedStudent.behavioralSupport) && (
                  <div className="text-orange-600 font-medium text-sm">
                    🤝 Special Support Required
                  </div>
                )}

                {(selectedStudent.attendance ?? 0) < 75 && (
                  <div className="text-red-600 font-medium text-sm">
                    ⚠️ Attendance Concern
                  </div>
                )}
              </div>
            </div>

            
            {/* NEW: Separate card for Excellence Details */}
            {(selectedStudent.giftedInSports || selectedStudent.otherExceptionalAchievement) && (
              <div className="bg-white p-4 rounded-lg border md:col-span-2">
                <h5 className="font-medium text-gray-800 mb-3">Non Academic Excellence Details</h5>
                <div className="space-y-4">
                  {selectedStudent.giftedInSports && (
                    <div className="flex items-start gap-2">
                      <Trophy className="h-4 w-4 text-blue-600 mt-0.5" />
                      <div>
                        <div className="text-sm font-medium text-gray-800">Sports Excellence</div>
                        <div className="text-sm text-gray-700">
                          {selectedStudent.sportsExcellenceDetails?.trim() || 'No details provided.'}
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedStudent.otherExceptionalAchievement && (
                    <div className="flex items-start gap-2">
                      <Award className="h-4 w-4 text-indigo-600 mt-0.5" />
                      <div>
                        <div className="text-sm font-medium text-gray-800">Other Exceptional Achievement</div>
                        <div className="text-sm text-gray-700">
                          {selectedStudent.otherExceptionalAchievementDetails?.trim() || 'No details provided.'}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Academic Progress (terms) */}
          <div className="bg-white p-4 rounded-lg border md:col-span-3 mt-4">
            <h5 className="font-medium text-gray-800 mb-3">Academic Progress </h5>
            {Array.isArray(selectedStudent.academicTerms) && selectedStudent.academicTerms.length ? (
              <div className="space-y-2">
                {selectedStudent.academicTerms.map((t, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-24 text-sm text-gray-600">{t.term || `Term ${i+1}`}</div>
                    <div className="flex-1 h-2 bg-gray-100 rounded">
                      <div
                        className={`h-2 rounded ${termBarColor(t.average)}`}
                        style={{ width: `${Math.max(0, Math.min(100, t.average ?? 0))}%` }}
                      />
                    </div>
                    <div className="w-12 text-right text-sm font-medium">{(t.average ?? 0)}%</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-sm text-gray-500">No term averages entered yet.</div>
            )}
            {(() => {
              const avg = overallTermAverage(selectedStudent.academicTerms || []);
              const st = statusFromAverage(avg);
              const delta = trendDelta(selectedStudent.academicTerms || []);
              return (
                <>
                  <div className="mt-3 text-sm text-gray-700 flex items-center gap-2">
                    <span>Overall Academic Performance:</span>
                    <AcademicStatusBadge avg={avg} size="sm" />
                  </div>

                  <div className="text-sm text-gray-700 mt-1 flex items-center gap-2">
                    <span>Progress:</span>
                    {delta == null ? (
                      <span>—</span>
                    ) : delta > 0 ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-green-600">
                        <ArrowUpRight className="h-4 w-4" /> +{delta}%
                      </span>
                    ) : delta < 0 ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                        <ArrowDownRight className="h-4 w-4" /> {delta}%
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-gray-600">
                        <Minus className="h-4 w-4" /> 0%
                      </span>
                    )}
                  </div>
                  <div className="mt-2 text-[11px] text-gray-500">
                    Green ≥ 85%, Blue 70–84%, Yellow 50–69%, Red &lt; 50%
                  </div>
                </>
              );
            })()}
          </div>

          {/* Attendance (monthly + annual) */}
          {(() => {
            const { monthly, annual } = computeAttendance(selectedStudent.attendanceByMonth || {});
            const monthsEntered = Object.keys(monthly).length;
            return (
              <div className="bg-white p-4 rounded-lg border md:col-span-3 mt-4">
                <div className="flex items-center justify-between mb-2">
                  <h5 className="font-medium text-gray-800">Attendance</h5>
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-full text-sm font-medium ${pctBadgeClass(annual ?? selectedStudent.attendance)}`}
                    title="Annual Attendance"
                  >
                    Annual Attendance: {annual == null ? (selectedStudent.attendance ?? '—') : `${annual}%`}
                  </span>
                </div>
                {monthsEntered ? (
                  <div className="text-xs text-gray-500 mb-2">({monthsEntered} months entered)</div>
                ) : null}
                {monthsEntered ? (
                  <>
                    <AttendanceGraph monthly={monthly} />
                    <div className="mt-2 text-[11px] text-gray-500">Green ≥ 90%, Yellow 75–89%, Red &lt; 75%</div>
                  </>
                ) : (
                  <div className="text-sm text-gray-500">No monthly attendance entered yet.</div>
                )}
              </div>
            );
          })()}

        </div>

        <div className="mt-6 flex justify-end space-x-3 border-t pt-4">
          <button
            onClick={() => handleStudentEdit(selectedStudent)}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center font-medium"
          >
            <Edit3 className="h-4 w-4 mr-2" />
            Edit Student Information
          </button>
          <button
            onClick={() => setSelectedStudent(null)}
            className="px-6 py-2 bg-gray-300 text-gray-700 rounded-lg hover:bg-gray-400 font-medium"
          >
            Close Profile
          </button>
        </div>
      </div>
    </div>
  </div>
)}


      {/* Edit Student Modal */}
{showEditModal && editingStudent && (
  <div
    className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50"
    onClick={() => setShowEditModal(false)}
  >
    <div
      className="bg-white rounded-lg shadow-xl max-w-4xl w-full h-[90vh] flex flex-col"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Fixed Header */}
      <div className="p-6 border-b border-gray-200 flex-shrink-0">
        <div className="flex justify-between items-center">
          <div>
            <button
              onClick={() => setShowEditModal(false)}
              className="text-blue-600 hover:text-blue-800 mb-2 flex items-center text-sm"
            >
              ← Back to Profile
            </button>
            <h3 className="text-2xl font-bold text-gray-900">Edit Student - {editingStudent.name || 'Unnamed'}</h3>
            <p className="text-gray-600">Index: {editingStudent.indexNumber || '—'} | Class: {editingStudent.class || '—'}</p>
          </div>
          <button
            onClick={() => setShowEditModal(false)}
            className="text-gray-400 hover:text-gray-600"
          >
            <X className="h-6 w-6" />
          </button>
        </div>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Personal Information */}
          <div className="space-y-4">
            <h4 className="font-semibold text-gray-900 border-b pb-2">Personal Information</h4>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
              <input
                type="text"
                value={editingStudent.name || ''}
                onChange={(e) => setEditingStudent({ ...editingStudent, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <div>
   <label className="block text-sm font-medium text-gray-700 mb-1">Registration Number</label>
   <input
     type="text"
     value={editingStudent.registrationNo || ''}
     onChange={(e) => setEditingStudent({ ...editingStudent, registrationNo: e.target.value })}
     className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
     placeholder="e.g., REG/2025/001"
   />
 </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Class</label>
              <select
                value={editingStudent.class || 'Grade 1A'}
                onChange={(e) => setEditingStudent({ ...editingStudent, class: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              >
                {['Grade 1A', 'Grade 1B', 'Grade 2A', 'Grade 2B', 'Grade 3A', 'Grade 3B', 'Grade 4A', 'Grade 4B', 'Grade 5A', 'Grade 5B', 'Grade 6A', 'Grade 6B', 'Grade 7A', 'Grade 7B', 'Grade 8A', 'Grade 8B', 'Grade 9A', 'Grade 9B', 'Grade 10A', 'Grade 10B', 'Grade 11A', 'Grade 11B', 'Grade 12A', 'Grade 12B', 'Grade 13A', 'Grade 13B'].map(grade => (
                  <option key={grade} value={grade}>{grade}</option>
                ))}
              </select>
            </div>
            {/* MOVED UP: Date of Birth should be directly after Class */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Date of Birth</label>
              <input
                type="date"
                value={editingStudent.dob || ''}
                onChange={(e) => setEditingStudent({ ...editingStudent, dob: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Home Telephone Number</label>
              <input
                type="text"
                value={editingStudent.homePhone || editingStudent.contact || ''}
                onChange={(e) => setEditingStudent({ ...editingStudent, homePhone: e.target.value, contact: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
              <textarea
                value={editingStudent.address || ''}
                onChange={(e) => setEditingStudent({ ...editingStudent, address: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                rows={3}
              />
            </div>
          </div>
          <div>
  <label className="block text-sm font-medium text-gray-700 mb-1">Photo URL</label>
  <div className="flex gap-2">
    <input
      type="url"
      value={editingStudent.photoUrl || ''}
      onChange={(e) =>
        setEditingStudent({ ...editingStudent, photoUrl: e.target.value })
      }
      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
      placeholder="Paste a direct image URL"
    />
    <button
      type="button"
      onClick={() =>
        setEditingStudent((s) => ({ ...s, photoUrl: toDriveImage(s.photoUrl || '') }))
      }
      className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50 text-sm"
      title="Convert Google Drive share URL to a direct image link"
    >
      Fix GDrive
    </button>
  </div>
  <p className="mt-1 text-xs text-gray-500">
    For Google Drive, set file to “Anyone with the link”. We’ll try the Drive thumbnail first and automatically fall back to a direct download if needed.
  </p>


  {/* Tiny live preview */}
  <div className="mt-2 h-16 w-16 rounded overflow-hidden border">
    <img
   src={
     toDriveImage(editingStudent.photoUrl || '') ||
     `https://ui-avatars.com/api/?name=${encodeURIComponent(editingStudent.name || 'Student')}&background=e0e7ff&color=3730a3&size=128&bold=true`
   }
      alt="Preview"
      className="w-full h-full object-cover"
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
   onError={(e)=>driveImgOnError(e, editingStudent.name)}
    />
  </div>
</div>



          {/* Family & Employment */}
          <div className="space-y-4">
            <h4 className="font-semibold text-gray-900 border-b pb-2">Family & Contact Information</h4>

            {/* Family Structure */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h5 className="font-medium text-gray-800 mb-3">Family Structure</h5>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Father Status</label>
                  <select
                    value={editingStudent.fatherStatus || 'present'}
                    onChange={(e) => setEditingStudent({ ...editingStudent, fatherStatus: e.target.value })}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                  >
                    <option value="present">Present</option>
                    <option value="deceased">Deceased</option>
                    <option value="absent">Absent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Mother Status</label>
                  <select
                    value={editingStudent.motherStatus || 'present'}
                    onChange={(e) => setEditingStudent({ ...editingStudent, motherStatus: e.target.value })}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                  >
                    <option value="present">Present</option>
                    <option value="deceased">Deceased</option>
                    <option value="absent">Absent</option>
                  </select>
                </div>
              </div>

              {/* Father Details */}
              {editingStudent.fatherStatus === 'present' && (
                <div className="mt-3 space-y-2">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Father's Name</label>
                    <input
                      type="text"
                      value={editingStudent.fatherName || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, fatherName: e.target.value })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="Father's full name"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Father's Contact</label>
                    <input
                      type="text"
                      value={editingStudent.fatherContact || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, fatherContact: e.target.value })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="071XXXXXXX"
                    />
                  </div>
                </div>
              )}

              {/* Mother Details */}
              {editingStudent.motherStatus === 'present' && (
                <div className="mt-3 space-y-2">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Mother's Name</label>
                    <input
                      type="text"
                      value={editingStudent.motherName || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, motherName: e.target.value })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="Mother's full name"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Mother's Contact</label>
                    <input
                      type="text"
                      value={editingStudent.motherContact || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, motherContact: e.target.value })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="071XXXXXXX"
                    />
                  </div>
                </div>
              )}

              {(editingStudent.fatherStatus !== 'present' && editingStudent.motherStatus !== 'present') && (
                <div className="mt-3 space-y-2">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Guardian Name</label>
                    <input
                      type="text"
                      value={editingStudent.guardianName || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, guardianName: e.target.value, guardianType: 'guardian' })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="Guardian's full name"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Guardian's Contact</label>
                    <input
                      type="text"
                      value={editingStudent.guardianContact || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, guardianContact: e.target.value })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="071XXXXXXX"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Relationship</label>
                    <select
                      value={editingStudent.guardianRelation || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, guardianRelation: e.target.value })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                    >
                      <option value="">Select Relationship</option>
                      <option value="Grandparent">Grandparent</option>
                      <option value="Uncle">Uncle</option>
                      <option value="Aunt">Aunt</option>
                      <option value="Elder Sibling">Elder Sibling</option>
                      <option value="Foster Parent">Foster Parent</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Parental Employment (EDIT) */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h5 className="font-medium text-gray-800 mb-3">Parental Employment</h5>

              {/* Father */}
              {editingStudent.fatherStatus === 'present' && (
                <div className="mb-3 border-b border-gray-200 pb-2">
                  <h6 className="text-sm font-medium text-gray-700 mb-1">Father</h6>
                  <div className="space-y-2">
                    <select
                      value={editingStudent.fatherEmployment || 'unemployed'}
                      onChange={(e) => setEditingStudent({ ...editingStudent, fatherEmployment: e.target.value })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                    >
                      <option value="unemployed">Unemployed</option>
                      <option value="government">Government</option>
                      <option value="private">Private</option>
                      <option value="abroad">Abroad</option>
                    </select>

                    {(editingStudent.fatherEmployment || 'unemployed') !== 'unemployed' && (
                      <input
                        type="text"
                        value={editingStudent.fatherJob || ''}
                        onChange={(e) => setEditingStudent({ ...editingStudent, fatherJob: e.target.value })}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                        placeholder="Job title"
                      />
                    )}

                    {(editingStudent.fatherEmployment || '') === 'abroad' && (
                      <input
                        type="text"
                        value={editingStudent.fatherCountry || ''}
                        onChange={(e) => setEditingStudent({ ...editingStudent, fatherCountry: e.target.value })}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                        placeholder="Country"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Mother */}
              {editingStudent.motherStatus === 'present' && (
                <div>
                  <h6 className="text-sm font-medium text-gray-700 mb-1">Mother</h6>
                  <div className="space-y-2">
                    <select
                      value={editingStudent.motherEmployment || 'unemployed'}
                      onChange={(e) => setEditingStudent({ ...editingStudent, motherEmployment: e.target.value })}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                    >
                      <option value="unemployed">Unemployed</option>
                      <option value="government">Government</option>
                      <option value="private">Private</option>
                      <option value="abroad">Abroad</option>
                    </select>

                    {(editingStudent.motherEmployment || 'unemployed') !== 'unemployed' && (
                      <input
                        type="text"
                        value={editingStudent.motherJob || ''}
                        onChange={(e) => setEditingStudent({ ...editingStudent, motherJob: e.target.value })}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                        placeholder="Job title"
                      />
                    )}

                    {(editingStudent.motherEmployment || '') === 'abroad' && (
                      <input
                        type="text"
                        value={editingStudent.motherCountry || ''}
                        onChange={(e) => setEditingStudent({ ...editingStudent, motherCountry: e.target.value })}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                        placeholder="Country"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Parent Engagement (EDIT) — COUNTS */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h5 className="font-medium text-gray-800 mb-3">Parent Engagement</h5>
              {(() => {
                const pe = editingStudent.parentEngagement || {};
                const { meetingPct, eventPct } = engagementPercents(pe);
                return (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Meetings Held</label>
                      <input
                        type="number" min="0"
                        value={(pe.meetingsHeld ?? 0).toString()}
                        onChange={(e) => setEditingStudent({
                          ...editingStudent,
                          parentEngagement: { ...pe, meetingsHeld: safeInt(e.target.value) }
                        })}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Meetings Attended</label>
                      <input
                        type="number" min="0"
                        value={(pe.meetingsAttended ?? 0).toString()}
                        onChange={(e) => setEditingStudent({
                          ...editingStudent,
                          parentEngagement: { ...pe, meetingsAttended: safeInt(e.target.value) }
                        })}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Events Held</label>
                      <input
                        type="number" min="0"
                        value={(pe.eventsHeld ?? 0).toString()}
                        onChange={(e) => setEditingStudent({
                          ...editingStudent,
                          parentEngagement: { ...pe, eventsHeld: safeInt(e.target.value) }
                        })}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Events Attended</label>
                      <input
                        type="number" min="0"
                        value={(pe.eventsAttended ?? 0).toString()}
                        onChange={(e) => setEditingStudent({
                          ...editingStudent,
                          parentEngagement: { ...pe, eventsAttended: safeInt(e.target.value) }
                        })}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      />
                    </div>

                    <div className="col-span-2 md:col-span-4 text-sm mt-1">
                      Parent Meeting Attendance: <b>{meetingPct == null ? "—" : `${meetingPct}%`}</b> &nbsp;|&nbsp;
                      School Event Attendance: <b>{eventPct == null ? "—" : `${eventPct}%`}</b>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Special Needs & Medical */}
          <div className="space-y-4 md:col-span-2">
            <h4 className="font-semibold text-gray-900 border-b pb-2">Special Needs & Medical Information</h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-gray-50 p-3 rounded-lg">
                <h5 className="font-medium text-gray-800 mb-3">Special Support Needs</h5>
                <div className="space-y-2">
                  <div className="flex items-center">
                    <input
                      type="checkbox"
                      id="editLearningDisability"
                      checked={!!editingStudent.learningDisability}
                      onChange={(e) => setEditingStudent({ ...editingStudent, learningDisability: e.target.checked })}
                      className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                    <label htmlFor="editLearningDisability" className="text-sm text-gray-700">Learning Disability Support</label>
                  </div>
                  <div className="flex items-center">
                    <input
                      type="checkbox"
                      id="editBehavioralSupport"
                      checked={!!editingStudent.behavioralSupport}
                      onChange={(e) => setEditingStudent({ ...editingStudent, behavioralSupport: e.target.checked })}
                      className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                    <label htmlFor="editBehavioralSupport" className="text-sm text-gray-700">Behavioral Counseling Support</label>
                  </div>
                </div>
              </div>

              <div className="bg-gray-50 p-3 rounded-lg">
                <h5 className="font-medium text-gray-800 mb-3">Medical Information</h5>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Medical Conditions</label>
                  <textarea
                    value={(editingStudent.medicalConditions || []).join(', ')}
                    onChange={(e) => setEditingStudent({
                      ...editingStudent,
                      medicalConditions: e.target.value
                        ? e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
                        : []
                    })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    rows={3}
                    placeholder="Enter conditions separated by commas"
                  />
                </div>
              </div>
            </div>

            {/* === Academic Levels (per term) === */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h5 className="font-medium text-gray-800 mb-3">Academic Levels (Term Averages)</h5>
              {(editingStudent.academicTerms || []).map((t, idx) => (
                <div key={idx} className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end mb-2">
                  <div className="col-span-2">
                    <label className="block text-xs text-gray-600 mb-1">Term</label>
                    <input
                      type="text"
                      value={t.term || `Term ${idx+1}`}
                      onChange={(e) => {
                        const arr = [...(editingStudent.academicTerms || [])];
                        arr[idx] = { ...arr[idx], term: e.target.value };
                        setEditingStudent({ ...editingStudent, academicTerms: arr });
                      }}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Average (0–100)</label>
                    <input
                      type="number" min="0" max="100"
                      value={(t.average ?? 0).toString()}
                      onChange={(e) => {
                        const arr = [...(editingStudent.academicTerms || [])];
                        arr[idx] = { ...arr[idx], average: safeInt(e.target.value) };
                        setEditingStudent({ ...editingStudent, academicTerms: arr });
                      }}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                    />
                  </div>
                  {idx === (editingStudent.academicTerms?.length ?? 0) - 1 && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="px-2 py-1 text-sm rounded border hover:bg-gray-100"
                        onClick={() => setEditingStudent({
                          ...editingStudent,
                          academicTerms: [ ...(editingStudent.academicTerms || []), { term: `Term ${(editingStudent.academicTerms?.length||0)+1}`, average: 0 } ]
                        })}
                      >
                        + Add Term
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {!editingStudent.academicTerms?.length && (
                <button
                  type="button"
                  className="px-2 py-1 text-sm rounded border hover:bg-gray-100"
                  onClick={() => setEditingStudent({ ...editingStudent, academicTerms: [{ term: "Term 1", average: 0 }] })}
                >
                  + Add Term
                </button>
              )}
            </div>

            {/* === Attendance (monthly counts) === */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h5 className="font-medium text-gray-800 mb-3">Attendance (Monthly)</h5>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {MONTHS.map((m) => {
                  const rec = (editingStudent.attendanceByMonth || {})[m] || { workingDays: 0, presentDays: 0 };
                  const pct = pct100(rec.presentDays, rec.workingDays);
                  return (
                    <div key={m} className="bg-white border rounded p-3">
                      <div className="text-sm font-medium mb-2">{m}</div>
                      <label className="block text-xs text-gray-600 mb-1">Working Days</label>
                      <input
                        type="number" min="0"
                        value={(rec.workingDays ?? 0).toString()}
                        onChange={(e) => {
                          const map = { ...(editingStudent.attendanceByMonth || {}) };
                          map[m] = { ...map[m], workingDays: safeInt(e.target.value) };
                          setEditingStudent({ ...editingStudent, attendanceByMonth: map });
                        }}
                        className="w-full mb-2 px-2 py-1 text-sm border border-gray-300 rounded"
                      />
                      <label className="block text-xs text-gray-600 mb-1">Present Days</label>
                      <input
                        type="number" min="0"
                        value={(rec.presentDays ?? 0).toString()}
                        onChange={(e) => {
                          const map = { ...(editingStudent.attendanceByMonth || {}) };
                          map[m] = { ...map[m], presentDays: safeInt(e.target.value) };
                          setEditingStudent({ ...editingStudent, attendanceByMonth: map });
                        }}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      />
                      <div className="mt-2 text-xs text-gray-600">
                        {pct == null ? "—" : <span className="font-semibold">{pct}%</span>} this month
                      </div>
                    </div>
                  );
                })}
              </div>
              {/* Live annual preview */}
              {(() => {
                const { annual } = computeAttendance(editingStudent.attendanceByMonth || {});
                return (
                  <div className="mt-3 text-sm">
                    Annual Attendance: <span className="font-semibold">{annual == null ? "—" : `${annual}%`}</span>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Financial + Performance (EDIT) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:col-span-2">
            {/* Financial Status (EDIT) */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h5 className="font-medium text-gray-800 mb-2">Financial Status</h5>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Fee Status</label>
                  <select
                    value={editingStudent.feeStatus || 'paid'}
                    onChange={(e) => setEditingStudent({ ...editingStudent, feeStatus: e.target.value })}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                  >
                    <option value="paid">Paid</option>
                    <option value="overdue">Overdue</option>
                  </select>
                </div>

                <div className="flex items-center">
                  <input
                    type="checkbox"
                    id="editScholarship"
                    checked={!!editingStudent.scholarship}
                    onChange={(e) => setEditingStudent({ ...editingStudent, scholarship: e.target.checked })}
                    className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  />
                  <label htmlFor="editScholarship" className="text-sm text-gray-700">Scholarship Student</label>
                </div>

                <div className="flex items-center">
                  <input
                    type="checkbox"
                    id="editFinancialSupport"
                    checked={!!editingStudent.financialSupport}
                    onChange={(e) => setEditingStudent({ ...editingStudent, financialSupport: e.target.checked })}
                    className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  />
                  <label htmlFor="editFinancialSupport" className="text-sm text-gray-700">Needs Financial Support</label>
                </div>
              </div>
            </div>

            {/* Performance & Excellence (EDIT) */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h5 className="font-medium text-gray-800 mb-2">Performance & Excellence</h5>
              <div className="space-y-2">
              
                <div className="flex items-center">
                  <input
                    type="checkbox"
                    id="editGiftedSports"
                    checked={!!editingStudent.giftedInSports}
                    onChange={(e) => setEditingStudent({ ...editingStudent, giftedInSports: e.target.checked })}
                    className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  />
                  <label htmlFor="editGiftedSports" className="text-sm text-gray-700">Sports Excellence</label>
                </div>
                {editingStudent.giftedInSports && (
                  <div className="mt-2">
                    <label className="block text-xs text-gray-600 mb-1">Sports Excellence Details</label>
                    <textarea
                      rows={3}
                      value={editingStudent.sportsExcellenceDetails || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, sportsExcellenceDetails: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
                      placeholder="e.g., National U15 100m champion; District football MVP 2024"
                    />
                  </div>
                )}
                <div className="flex items-center">
                  <input
                    type="checkbox"
                    id="editOtherExceptionalAchievement"
                    checked={!!editingStudent.otherExceptionalAchievement}
                    onChange={(e) => setEditingStudent({ ...editingStudent, otherExceptionalAchievement: e.target.checked })}
                    className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  />
                  <label htmlFor="editOtherExceptionalAchievement" className="text-sm text-gray-700">Other Exceptional Achievement</label>
                </div>
                {editingStudent.otherExceptionalAchievement && (
                  <div className="mt-2">
                    <label className="block text-xs text-gray-600 mb-1">Other Achievement Details</label>
                    <textarea
                      rows={3}
                      value={editingStudent.otherExceptionalAchievementDetails || ''}
                      onChange={(e) => setEditingStudent({ ...editingStudent, otherExceptionalAchievementDetails: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
                      placeholder="e.g., National Science Olympiad medalist; Art exhibition winner"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fixed Footer */}
      <div className="p-6 border-t border-gray-200 flex justify-end space-x-3 flex-shrink-0 bg-white">
        <button
          onClick={handleSaveStudent}
          className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center font-medium"
        >
          <Save className="h-4 w-4 mr-2" />
          Save Changes
        </button>
        <button
          onClick={() => setShowEditModal(false)}
          className="px-6 py-2 bg-gray-300 text-gray-700 rounded-lg hover:bg-gray-400"
        >
          Cancel
        </button>
      </div>
    </div>
  </div>
)}


      {/* ===============================
    Add New Student Modal (NEW)
    =============================== */}
{showAddModal && (
  <div
    className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50"
    onClick={() => setShowAddModal(false)}
  >
    <div
      className="bg-white rounded-lg shadow-xl max-w-6xl w-full max-h-[90vh] overflow-y-auto"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="p-6 border-b">
        <div className="flex items-start justify-between">
          <div>
            <button
              onClick={() => setShowAddModal(false)}
              className="text-blue-600 hover:text-blue-800 mb-2 flex items-center text-sm"
            >
              ← Back
            </button>
            <h3 className="text-2xl font-bold text-gray-900">Add New Student</h3>
            <p className="text-gray-600 text-sm">Fill in the student details below.</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="h-16 w-16 rounded-lg overflow-hidden border">
              <img
                className="w-full h-full object-cover"
                src={ toDriveImage(newStudent.photoUrl || '') || `https://api.dicebear.com/...` }
                crossOrigin="anonymous"
 referrerPolicy="no-referrer"
 
                alt="Preview"
                onError={(e)=>driveImgOnError(e, newStudent.name)}
              />
            </div>
          </div>
        </div>

        {/* Stepper */}
        <div className="mt-4 flex items-center gap-2 text-xs">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="flex items-center">
              <div
                className={`h-7 w-7 rounded-full flex items-center justify-center font-semibold ${
                  addStudentStep >= n ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-gray-700'
                }`}
              >
                {n}
              </div>
              {n < 4 && <div className="w-8 h-px bg-gray-300 mx-2" />}
            </div>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="p-6 space-y-6">
        {/* STEP 1: Personal & Contact */}
        {addStudentStep === 1 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h4 className="font-semibold text-gray-900 border-b pb-2">Personal Information</h4>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  value={newStudent.name}
                  onChange={(e) => setNewStudent({ ...newStudent, name: e.target.value })}
                  className={`w-full px-3 py-2 border rounded-md focus:ring-2 focus:ring-blue-500 ${
                    formErrors.name ? 'border-red-400' : 'border-gray-300'
                  }`}
                  placeholder="e.g. Nimal Perera"
                />
                {formErrors.name && <p className="text-xs text-red-600 mt-1">{formErrors.name}</p>}
              </div>

 <div>
   <label className="block text-sm font-medium text-gray-700 mb-1">Registration Number</label>
   <input
     type="text"
     value={newStudent.registrationNo || ''}
     onChange={(e) => setNewStudent({ ...newStudent, registrationNo: e.target.value })}
     className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
     placeholder="e.g., REG/2025/001"
   />
 </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Class *</label>
                <select
                  value={newStudent.class}
                  onChange={(e) => setNewStudent({ ...newStudent, class: e.target.value })}
                  className={`w-full px-3 py-2 border rounded-md focus:ring-2 focus:ring-blue-500 ${
                    formErrors.class ? 'border-red-400' : 'border-gray-300'
                  }`}
                >
                  {[
                    'Grade 1A','Grade 1B','Grade 2A','Grade 2B','Grade 3A','Grade 3B','Grade 4A','Grade 4B',
                    'Grade 5A','Grade 5B','Grade 6A','Grade 6B','Grade 7A','Grade 7B','Grade 8A','Grade 8B',
                    'Grade 9A','Grade 9B','Grade 10A','Grade 10B','Grade 11A','Grade 11B','Grade 12A',
                    'Grade 12B','Grade 13A','Grade 13B'
                  ].map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
                {formErrors.class && <p className="text-xs text-red-600 mt-1">{formErrors.class}</p>}
              </div>

              

              {/* MOVED HERE: Date of Birth under Personal Information */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date of Birth</label>
                <input
                  type="date"
                  value={newStudent.dob}
                  onChange={(e) => setNewStudent({ ...newStudent, dob: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
                />
              </div>


              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Photo URL</label>
                <input
                  type="url"
                  value={newStudent.photoUrl}
                  onChange={(e) =>
 setNewStudent({ ...newStudent, photoUrl: toDriveImage(e.target.value) }) 
}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
                  placeholder="https://example.com/photo.jpg"
                />
              </div>
            </div>

            <div className="space-y-4">
              <h4 className="font-semibold text-gray-900 border-b pb-2">Contact & Address</h4>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Home Telephone Number *
                </label>
                <input
                  type="text"
                  value={newStudent.homePhone}
                  onChange={(e) =>
                    setNewStudent({ ...newStudent, homePhone: e.target.value, contact: e.target.value })
                  }
                  className={`w-full px-3 py-2 border rounded-md focus:ring-2 focus:ring-blue-500 ${
                    formErrors.homePhone ? 'border-red-400' : 'border-gray-300'
                  }`}
                  placeholder="071xxxxxxx"
                />
                {formErrors.homePhone && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.homePhone}</p>
                )}
              </div>



              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Home Address</label>
                <textarea
                  rows={3}
                  value={newStudent.address}
                  onChange={(e) => setNewStudent({ ...newStudent, address: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
                  placeholder="No. 123, Sample Road, City"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Family & Employment */}
        {addStudentStep === 2 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Family Structure */}
            <div className="space-y-3">
              <h4 className="font-semibold text-gray-900 border-b pb-2">Family Structure</h4>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Father Status</label>
                  <select
                    value={newStudent.fatherStatus}
                    onChange={(e) =>
                      setNewStudent({ ...newStudent, fatherStatus: e.target.value })
                    }
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                  >
                    <option value="present">Present</option>
                    <option value="deceased">Deceased</option>
                    <option value="absent">Absent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Mother Status</label>
                  <select
                    value={newStudent.motherStatus}
                    onChange={(e) =>
                      setNewStudent({ ...newStudent, motherStatus: e.target.value })
                    }
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                  >
                    <option value="present">Present</option>
                    <option value="deceased">Deceased</option>
                    <option value="absent">Absent</option>
                  </select>
                </div>
              </div>

              {/* Father details */}
              {newStudent.fatherStatus === 'present' && (
                <div className="bg-gray-50 border rounded p-3 space-y-2">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Father's Name</label>
                    <input
                      type="text"
                      value={newStudent.fatherName}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, fatherName: e.target.value })
                      }
                      className={`w-full px-2 py-1 text-sm border rounded ${
                        formErrors.fatherName ? 'border-red-400' : 'border-gray-300'
                      }`}
                    />
                    {formErrors.fatherName && (
                      <p className="text-xs text-red-600 mt-1">{formErrors.fatherName}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Father's Contact</label>
                    <input
                      type="text"
                      value={newStudent.fatherContact}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, fatherContact: e.target.value })
                      }
                      className={`w-full px-2 py-1 text-sm border rounded ${
                        formErrors.fatherContact ? 'border-red-400' : 'border-gray-300'
                      }`}
                    />
                    {formErrors.fatherContact && (
                      <p className="text-xs text-red-600 mt-1">{formErrors.fatherContact}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Mother details */}
              {newStudent.motherStatus === 'present' && (
                <div className="bg-gray-50 border rounded p-3 space-y-2">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Mother's Name</label>
                    <input
                      type="text"
                      value={newStudent.motherName}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, motherName: e.target.value })
                      }
                      className={`w-full px-2 py-1 text-sm border rounded ${
                        formErrors.motherName ? 'border-red-400' : 'border-gray-300'
                      }`}
                    />
                    {formErrors.motherName && (
                      <p className="text-xs text-red-600 mt-1">{formErrors.motherName}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Mother's Contact</label>
                    <input
                      type="text"
                      value={newStudent.motherContact}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, motherContact: e.target.value })
                      }
                      className={`w-full px-2 py-1 text-sm border rounded ${
                        formErrors.motherContact ? 'border-red-400' : 'border-gray-300'
                      }`}
                    />
                    {formErrors.motherContact && (
                      <p className="text-xs text-red-600 mt-1">{formErrors.motherContact}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Guardian details if both parents not present */}
              {newStudent.fatherStatus !== 'present' &&
                newStudent.motherStatus !== 'present' && (
                  <div className="bg-gray-50 border rounded p-3 space-y-2">
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">
                        Guardian Name
                      </label>
                      <input
                        type="text"
                        value={newStudent.guardianName}
                        onChange={(e) =>
                          setNewStudent({
                            ...newStudent,
                            guardianName: e.target.value,
                            guardianType: 'guardian',
                          })
                        }
                        className={`w-full px-2 py-1 text-sm border rounded ${
                          formErrors.guardianName ? 'border-red-400' : 'border-gray-300'
                        }`}
                      />
                      {formErrors.guardianName && (
                        <p className="text-xs text-red-600 mt-1">
                          {formErrors.guardianName}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">
                        Guardian Contact
                      </label>
                      <input
                        type="text"
                        value={newStudent.guardianContact}
                        onChange={(e) =>
                          setNewStudent({ ...newStudent, guardianContact: e.target.value })
                        }
                        className={`w-full px-2 py-1 text-sm border rounded ${
                          formErrors.guardianContact ? 'border-red-400' : 'border-gray-300'
                        }`}
                      />
                      {formErrors.guardianContact && (
                        <p className="text-xs text-red-600 mt-1">
                          {formErrors.guardianContact}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">
                        Relationship
                      </label>
                      <select
                        value={newStudent.guardianRelation}
                        onChange={(e) =>
                          setNewStudent({
                            ...newStudent,
                            guardianRelation: e.target.value,
                          })
                        }
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      >
                        <option value="">Select</option>
                        <option value="Grandparent">Grandparent</option>
                        <option value="Uncle">Uncle</option>
                        <option value="Aunt">Aunt</option>
                        <option value="Elder Sibling">Elder Sibling</option>
                        <option value="Foster Parent">Foster Parent</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                  </div>
                )}
            </div>

            {/* Parental Employment */}
            <div className="space-y-3">
              <h4 className="font-semibold text-gray-900 border-b pb-2">
                Parental Employment
              </h4>

              {/* Father */}
              {newStudent.fatherStatus === 'present' && (
                <div className="bg-white border rounded p-3 space-y-2">
                  <h6 className="text-sm font-medium text-gray-700">Father</h6>
                  <select
                    value={newStudent.fatherEmployment}
                    onChange={(e) =>
                      setNewStudent({ ...newStudent, fatherEmployment: e.target.value })
                    }
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                  >
                    <option value="unemployed">Unemployed</option>
                    <option value="government">Government</option>
                    <option value="private">Private</option>
                    <option value="abroad">Abroad</option>
                  </select>

                  {newStudent.fatherEmployment !== 'unemployed' && (
                    <input
                      type="text"
                      value={newStudent.fatherJob}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, fatherJob: e.target.value })
                      }
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="Job title"
                    />
                  )}
                  {newStudent.fatherEmployment === 'abroad' && (
                    <input
                      type="text"
                      value={newStudent.fatherCountry}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, fatherCountry: e.target.value })
                      }
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="Country"
                    />
                  )}
                </div>
              )}

              {/* Mother */}
              {newStudent.motherStatus === 'present' && (
                <div className="bg-white border rounded p-3 space-y-2">
                  <h6 className="text-sm font-medium text-gray-700">Mother</h6>
                  <select
                    value={newStudent.motherEmployment}
                    onChange={(e) =>
                      setNewStudent({ ...newStudent, motherEmployment: e.target.value })
                    }
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                  >
                    <option value="unemployed">Unemployed</option>
                    <option value="government">Government</option>
                    <option value="private">Private</option>
                    <option value="abroad">Abroad</option>
                  </select>

                  {newStudent.motherEmployment !== 'unemployed' && (
                    <input
                      type="text"
                      value={newStudent.motherJob}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, motherJob: e.target.value })
                      }
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="Job title"
                    />
                  )}
                  {newStudent.motherEmployment === 'abroad' && (
                    <input
                      type="text"
                      value={newStudent.motherCountry}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, motherCountry: e.target.value })
                      }
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      placeholder="Country"
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 3: Academics, Attendance & Engagement */}
        {addStudentStep === 3 && (
          <div className="space-y-6">
            {/* Academic Terms */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h4 className="font-semibold text-gray-900 mb-3">Academic Levels (Term Averages)</h4>
              {(newStudent.academicTerms || []).map((t, idx) => (
                <div key={idx} className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end mb-2">
                  <div className="col-span-2">
                    <label className="block text-xs text-gray-600 mb-1">Term</label>
                    <input
                      type="text"
                      value={t.term || `Term ${idx + 1}`}
                      onChange={(e) => {
                        const arr = [...newStudent.academicTerms];
                        arr[idx] = { ...arr[idx], term: e.target.value };
                        setNewStudent({ ...newStudent, academicTerms: arr });
                      }}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Average (0–100)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={(t.average ?? 0).toString()}
                      onChange={(e) => {
                        const arr = [...newStudent.academicTerms];
                        arr[idx] = { ...arr[idx], average: safeInt(e.target.value) };
                        setNewStudent({ ...newStudent, academicTerms: arr });
                      }}
                      className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                    />
                  </div>
                  {idx === newStudent.academicTerms.length - 1 && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="px-2 py-1 text-sm rounded border hover:bg-gray-100"
                        onClick={() =>
                          setNewStudent({
                            ...newStudent,
                            academicTerms: [
                              ...newStudent.academicTerms,
                              { term: `Term ${newStudent.academicTerms.length + 1}`, average: 0 },
                            ],
                          })
                        }
                      >
                        + Add Term
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {/* If no terms yet, allow adding the first one */}
              {!(newStudent.academicTerms || []).length && (
                <button
                  type="button"
                  className="px-2 py-1 text-sm rounded border hover:bg-gray-100"
                  onClick={() =>
                    setNewStudent({
                      ...newStudent,
                      academicTerms: [{ term: 'Term 1', average: 0 }],
                    })
                  }
                >
                  + Add Term
                </button>
              )}
            </div>

            {/* Attendance (Monthly) */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h4 className="font-semibold text-gray-900 mb-3">Attendance (Monthly)</h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {MONTHS.map((m) => {
                  const rec = (newStudent.attendanceByMonth || {})[m] || {
                    workingDays: 0,
                    presentDays: 0,
                  };
                  const pct = pct100(rec.presentDays, rec.workingDays);
                  return (
                    <div key={m} className="bg-white border rounded p-3">
                      <div className="text-sm font-medium mb-2">{m}</div>
                      <label className="block text-xs text-gray-600 mb-1">Working Days</label>
                      <input
                        type="number"
                        min="0"
                        value={(rec.workingDays ?? 0).toString()}
                        onChange={(e) => {
                          const map = { ...(newStudent.attendanceByMonth || {}) };
                          map[m] = { ...map[m], workingDays: safeInt(e.target.value) };
                          setNewStudent({ ...newStudent, attendanceByMonth: map });
                        }}
                        className="w-full mb-2 px-2 py-1 text-sm border border-gray-300 rounded"
                      />
                      <label className="block text-xs text-gray-600 mb-1">Present Days</label>
                      <input
                        type="number"
                        min="0"
                        value={(rec.presentDays ?? 0).toString()}
                        onChange={(e) => {
                          const map = { ...(newStudent.attendanceByMonth || {}) };
                          map[m] = { ...map[m], presentDays: safeInt(e.target.value) };
                          setNewStudent({ ...newStudent, attendanceByMonth: map });
                        }}
                        className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                      />
                      <div className="mt-2 text-xs text-gray-600">
                        {pct == null ? '—' : <span className="font-semibold">{pct}%</span>} this month
                      </div>
                    </div>
                  );
                })}
              </div>
              {/* Live annual preview */}
              {(() => {
                const { annual } = computeAttendance(newStudent.attendanceByMonth || {});
                return (
                  <div className="mt-3 text-sm">
                    Annual Attendance:{' '}
                    <span className="font-semibold">{annual == null ? '—' : `${annual}%`}</span>
                  </div>
                );
              })()}
            </div>

            {/* Parent Engagement (Counts) */}
            <div className="bg-gray-50 p-3 rounded-lg">
              <h4 className="font-semibold text-gray-900 mb-3">Parent Engagement</h4>
              {(() => {
                const pe = newStudent.parentEngagement || {};
                const { meetingPct, eventPct } = engagementPercents(pe);
                return (
                  <>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Meetings Held</label>
                        <input
                          type="number"
                          min="0"
                          value={(pe.meetingsHeld ?? 0).toString()}
                          onChange={(e) =>
                            setNewStudent({
                              ...newStudent,
                              parentEngagement: {
                                ...pe,
                                meetingsHeld: safeInt(e.target.value),
                              },
                            })
                          }
                          className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Meetings Attended</label>
                        <input
                          type="number"
                          min="0"
                          value={(pe.meetingsAttended ?? 0).toString()}
                          onChange={(e) =>
                            setNewStudent({
                              ...newStudent,
                              parentEngagement: {
                                ...pe,
                                meetingsAttended: safeInt(e.target.value),
                              },
                            })
                          }
                          className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Events Held</label>
                        <input
                          type="number"
                          min="0"
                          value={(pe.eventsHeld ?? 0).toString()}
                          onChange={(e) =>
                            setNewStudent({
                              ...newStudent,
                              parentEngagement: {
                                ...pe,
                                eventsHeld: safeInt(e.target.value),
                              },
                            })
                          }
                          className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Events Attended</label>
                        <input
                          type="number"
                          min="0"
                          value={(pe.eventsAttended ?? 0).toString()}
                          onChange={(e) =>
                            setNewStudent({
                              ...newStudent,
                              parentEngagement: {
                                ...pe,
                                eventsAttended: safeInt(e.target.value),
                              },
                            })
                          }
                          className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                        />
                      </div>
                    </div>
                    <div className="text-sm mt-2">
                      Parent Meeting Attendance:{' '}
                      <b>{meetingPct == null ? '—' : `${meetingPct}%`}</b> &nbsp;|&nbsp; School Event
                      Attendance: <b>{eventPct == null ? '—' : `${eventPct}%`}</b>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* STEP 4: Financial, Special Needs, Performance & Review */}
        {addStudentStep === 4 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Financial */}
            <div className="space-y-3">
              <h4 className="font-semibold text-gray-900 border-b pb-2">Financial</h4>
              <div>
                <label className="block text-xs text-gray-600 mb-1">Fee Status</label>
                <select
                  value={newStudent.feeStatus}
                  onChange={(e) => setNewStudent({ ...newStudent, feeStatus: e.target.value })}
                  className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
                >
                  <option value="paid">Paid</option>
                  <option value="overdue">Overdue</option>
                </select>
              </div>
              <div className="flex items-center">
                <input
                  id="nsScholarship"
                  type="checkbox"
                  checked={!!newStudent.scholarship}
                  onChange={(e) => setNewStudent({ ...newStudent, scholarship: e.target.checked })}
                  className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <label htmlFor="nsScholarship" className="text-sm text-gray-700">
                  Scholarship Student
                </label>
              </div>
              <div className="flex items-center">
                <input
                  id="nsFinancialSupport"
                  type="checkbox"
                  checked={!!newStudent.financialSupport}
                  onChange={(e) =>
                    setNewStudent({ ...newStudent, financialSupport: e.target.checked })
                  }
                  className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <label htmlFor="nsFinancialSupport" className="text-sm text-gray-700">
                  Needs Financial Support
                </label>
              </div>
            </div>

            {/* Special Needs (separated) */}
            <div className="space-y-3">
              <h4 className="font-semibold text-gray-900 border-b pb-2">Special Needs</h4>

              <div className="flex items-center">
                <input
                  id="nsLearning"
                  type="checkbox"
                  checked={!!newStudent.learningDisability}
                  onChange={(e) =>
                    setNewStudent({ ...newStudent, learningDisability: e.target.checked })
                  }
                  className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <label htmlFor="nsLearning" className="text-sm text-gray-700">
                  Learning Disability Support
                </label>
              </div>
              <div className="flex items-center">
                <input
                  id="nsBehavioral"
                  type="checkbox"
                  checked={!!newStudent.behavioralSupport}
                  onChange={(e) =>
                    setNewStudent({ ...newStudent, behavioralSupport: e.target.checked })
                  }
                  className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <label htmlFor="nsBehavioral" className="text-sm text-gray-700">
                  Behavioral Counseling Support
                </label>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Medical Conditions
                </label>
                <textarea
                  rows={3}
                  value={(newStudent.medicalConditions || []).join(', ')}
                  onChange={(e) =>
                    setNewStudent({
                      ...newStudent,
                      medicalConditions: e.target.value
                        ? e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
                        : [],
                    })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
                  placeholder="Enter conditions separated by commas"
                />
              </div>

              
              

              
                  
              
            </div>

            
            {/* NEW: Performance (separate section) */}
            <div className="space-y-3">
              <h4 className="font-semibold text-gray-900 border-b pb-2">Performance</h4>

              <div className="flex items-center">
                <input
                  id="nsGiftedSports"
                  type="checkbox"
                  checked={!!newStudent.giftedInSports}
                  onChange={(e) =>
                    setNewStudent({ ...newStudent, giftedInSports: e.target.checked })
                  }
                  className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <label htmlFor="nsGiftedSports" className="text-sm text-gray-700">
                  Sports Excellence
                </label>
              </div>
              {newStudent.giftedInSports && (
                <div className="mt-2">
                  <label className="block text-xs text-gray-600 mb-1">Sports Excellence Details</label>
                  <textarea
                    rows={3}
                    value={newStudent.sportsExcellenceDetails || ''}
                    onChange={(e) => setNewStudent({ ...newStudent, sportsExcellenceDetails: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
                    placeholder="e.g., Team captain; provincial tournament winner; records, positions, years"
                  />
                </div>
              )}

              <div className="flex items-center">
                <input
                  id="nsOtherAchievement"
                  type="checkbox"
                  checked={!!newStudent.otherExceptionalAchievement}
                  onChange={(e) =>
                    setNewStudent({
                      ...newStudent,
                      otherExceptionalAchievement: e.target.checked,
                    })
                  }
                  className="mr-2 h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <label htmlFor="nsOtherAchievement" className="text-sm text-gray-700">
                  Other Exceptional Achievement
                </label>
              </div>
              {newStudent.otherExceptionalAchievement && (
                <div className="mt-2">
                  <label className="block text-xs text-gray-600 mb-1">Other Achievement Details</label>
                  <textarea
                    rows={3}
                    value={newStudent.otherExceptionalAchievementDetails || ''}
                    onChange={(e) => setNewStudent({ ...newStudent, otherExceptionalAchievementDetails: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
                    placeholder="e.g., Debate champion; music grades; national competitions; community awards"
                  />
                </div>
              )}
            </div>

            {/* Quick Review */}
            <div className="md:col-span-2 bg-gradient-to-r from-blue-50 to-indigo-50 p-4 rounded-lg border">
              <h4 className="font-semibold text-gray-900 mb-2">Quick Review</h4>
              <div className="text-sm grid grid-cols-1 md:grid-cols-3 gap-2">
                <div>
                  <span className="text-gray-600">Name:</span>{' '}
                  <b>{newStudent.name || '—'}</b>
                </div>
                <div>
                  <span className="text-gray-600">Class:</span>{' '}
                  <b>{newStudent.class || '—'}</b>
                </div>
                <div>
                  <span className="text-gray-600">Home Phone:</span>{' '}
                  <b>{newStudent.homePhone || '—'}</b>
                </div>
                <div>
                  <span className="text-gray-600">Fee Status:</span>{' '}
                  <b>{newStudent.feeStatus || '—'}</b>
                </div>
                <div>
                  {(() => {
                    const { annual: nsAnnual } = computeAttendance(newStudent.attendanceByMonth || {});
                    return (
                      <>
                        <span className="text-gray-600">Attendance:</span>{' '}
                        <b className={pctTextClass(nsAnnual)}>
                          {nsAnnual == null ? '—' : `${nsAnnual}%`}
                        </b>
                      </>
                    );
                  })()}
                </div>
                <div>
                  {(() => {
                    const avg = overallTermAverage(newStudent.academicTerms || []);
                    return (
                      <>
                        <span className="text-gray-600">Overall Academic Performance:</span>{' '}
                        <AcademicStatusBadge avg={avg} size="sm" />
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="p-6 border-t bg-white flex items-center justify-between">
        <button
          onClick={() => {
            if (addStudentStep === 1) {
              setShowAddModal(false);
              return;
            }
            setAddStudentStep((s) => Math.max(1, s - 1));
          }}
          className="px-4 py-2 rounded-lg border bg-white hover:bg-gray-50"
        >
          {addStudentStep === 1 ? 'Cancel' : 'Back'}
        </button>

        <div className="flex items-center gap-3">
          {addStudentStep < 4 && (
            <button
              onClick={() => {
                // lightweight per-step validation (same rules as final)
                const errs = {};
                if (addStudentStep === 1) {
                  if (!newStudent.name) errs.name = 'Name is required';
                  if (!newStudent.class) errs.class = 'Class is required';
                  if (!newStudent.homePhone) errs.homePhone = 'Home telephone number is required';
                }
                if (addStudentStep === 2) {
                  const hasParents =
                    newStudent.fatherStatus === 'present' || newStudent.motherStatus === 'present';
                  if (hasParents) {
                    if (newStudent.fatherStatus === 'present' && !newStudent.fatherName) {
                      errs.fatherName = 'Father name is required';
                    }
                    if (newStudent.fatherStatus === 'present' && !newStudent.fatherContact) {
                      errs.fatherContact = 'Father contact is required';
                    }
                    if (newStudent.motherStatus === 'present' && !newStudent.motherName) {
                      errs.motherName = 'Mother name is required';
                    }
                    if (newStudent.motherStatus === 'present' && !newStudent.motherContact) {
                      errs.motherContact = 'Mother contact is required';
                    }
                  } else {
                    if (!newStudent.guardianName) errs.guardianName = 'Guardian name is required';
                    if (!newStudent.guardianContact)
                      errs.guardianContact = 'Guardian contact is required';
                  }
                }
                setFormErrors(errs);
                if (Object.keys(errs).length) return;
                setAddStudentStep((s) => Math.min(4, s + 1));
              }}
              className="px-6 py-2 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
            >
              Next
            </button>
          )}

          {addStudentStep === 4 && (
            <button
              onClick={handleSaveNewStudent}
              className="px-6 py-2 rounded-lg bg-green-600 text-white hover:bg-green-700 flex items-center"
            >
              <Save className="h-4 w-4 mr-2" />
              Save Student
            </button>
          )}
        </div>
      </div>
    </div>
  </div>
)}

    </div>
  );
};
/* =======================
   AttendanceGraph (NEW)
   ======================= */
const AttendanceGraph = ({ monthly = {} }) => {
  const data = MONTHS.map((m) => monthly[m] ?? null);
  const MAX = 64; // px bar height
  return (
    <div className="w-full">
      {/* Extra height to fit % label above each bar */}
      <div className="flex items-end gap-1 h-24">
        {data.map((v, i) => {
          const month = MONTHS[i];
          const h = v == null ? 4 : Math.max(4, Math.round((v / 100) * MAX));
          const color =
            v == null
              ? 'bg-gray-200'
              : v >= 90
              ? 'bg-green-500'
              : v >= 75
              ? 'bg-yellow-500'
              : 'bg-red-500';
          return (
            <div key={month} className="flex-1 flex flex-col items-center">
              <div className={`text-[10px] mb-1 font-medium ${pctTextClass(v)}`}>{v == null ? '—' : `${v}%`}</div>
              <div
                className={`w-full rounded-t ${color}`}
                style={{ height: `${h}px` }}
                title={v == null ? `${month}: —` : `${month}: ${v}%`}
                aria-label={v == null ? `${month}: No data` : `${month}: ${v}%`}
              />
              <div className="text-[10px] mt-1 text-gray-500">{month}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* =======================

   SectionPicker (NEW)
   ======================= */
const SectionPicker = ({ students = [], grade, onPick }) => {
  // Build a count of sections in the selected grade
  const counts = useMemo(() => {
    const map = new Map(); // key: section (string or null) -> count
    for (const s of students) {
      const p = parseClassName(s.class);
      if (p.grade !== grade) continue;
      const key = p.section ?? null;
      map.set(key, (map.get(key) || 0) + 1);
    }
    // sort: null (no section) last, then A..Z
    const arr = [...map.entries()].sort((a, b) => {
      const [sa] = a, [sb] = b;
      if (sa === null && sb === null) return 0;
      if (sa === null) return 1;
      if (sb === null) return -1;
      return sa.localeCompare(sb);
    });
    return arr;
  }, [students, grade]);

  if (!counts.length) {
    return <div className="text-sm text-gray-500">No sections found for Grade {grade}.</div>;
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
      {counts.map(([sec, count]) => (
        <button
          key={sec ?? 'none'}
          onClick={() => onPick(sec)} // sec can be 'A' | 'B' | ... | null
          className="flex items-center justify-between rounded-lg border p-3 hover:bg-gray-50 transition-colors"
          title={`Open Grade ${grade}${sec || ''}`}
        >
          <span className="text-sm font-medium text-gray-800">
            Section {sec ?? '—'}
          </span>
          <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-700">
            {count}
          </span>
        </button>
      ))}
    </div>
  );
};

export default SchoolDashboard;










