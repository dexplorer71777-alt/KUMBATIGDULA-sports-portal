import React, { useState, useEffect, useCallback, useMemo } from 'react';
// --- START: CONVERTED FIREBASE IMPORTS TO V8/COMPAT STYLE ---
import firebase from 'firebase/compat/app';
import 'firebase/compat/auth';
import 'firebase/compat/firestore';
// --- END: CONVERTED FIREBASE IMPORTS TO V8/COMPAT STYLE ---

// We are forced to use the V9 'serverTimestamp' which is compatible with V8/Compat database write operations.
import { serverTimestamp } from 'firebase/firestore'; 

// --- Global Firebase & Environment Variables ---

// ------------------------------------------------------------------------------------------------
// FIX APPLIED: Reverting to Canvas environment variables for execution within this environment.
// NOTE: These three lines MUST be replaced with your hardcoded config for public deployment.
// ------------------------------------------------------------------------------------------------

const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// Helper to safely get nested data
const safeGet = (obj, path, defaultValue = null) => {
  return path.split('.').reduce((acc, part) => acc && acc[part] !== undefined ? acc[part] : defaultValue, obj);
};

// --- FireBase Initialization & Hooks ---

function useFirebase() {
  const [db, setDb] = useState(null);
  const [auth, setAuth] = useState(null);
  const [userId, setUserId] = useState(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    try {
      // 1. ADDED GUARD: Check if firebaseConfig is empty 
      if (Object.keys(firebaseConfig).length === 0) {
        console.warn("Firebase Configuration Missing: The app is running in LOCAL DEVELOPMENT MODE without data sync. If you are deploying publicly, ensure the config object is set.");
        setUserId('local-guest-user'); // Provide a fallback ID for local testing
        setIsAuthReady(true);
        return; 
      }
      
      // --- START: UPDATED FIREBASE FUNCTION CALLS TO V8/COMPAT STYLE ---
      // We must check if an app has already been initialized to avoid errors in React development mode
      let app;
      if (!firebase.apps.length) {
          app = firebase.initializeApp(firebaseConfig);
      } else {
          app = firebase.app();
      }

      const firestoreDb = firebase.firestore(app);
      const firebaseAuth = firebase.auth(app);
      // --- END: UPDATED FIREBASE FUNCTION CALLS TO V8/COMPAT STYLE ---
      
      setDb(firestoreDb);
      setAuth(firebaseAuth);

      // Set Firebase log level for debugging
      firestoreDb.settings({ experimentalForceLongPolling: true });
      firebase.firestore.setLogLevel('debug');


      const unsubscribe = firebaseAuth.onAuthStateChanged(async (user) => {
        if (user) {
          setUserId(user.uid);
        } else {
          // Attempt to sign in
          try {
            if (initialAuthToken) {
              await firebaseAuth.signInWithCustomToken(initialAuthToken);
            } else {
              // Sign in anonymously if no custom token is provided (like in public deployment)
              await firebaseAuth.signInAnonymously();
            }
          } catch (e) {
            console.error("Firebase Sign-in Failed:", e);
            setUserId(null); // Keep user null if sign-in failed
          }
        }
        setIsAuthReady(true);
      });

      return () => unsubscribe();
    } catch (e) {
      console.error("Error initializing Firebase:", e);
      setIsAuthReady(true); // Ensure app proceeds even if Firebase fails
    }
  }, []);

  return { db, userId, isAuthReady, isAdmin, setIsAdmin };
}

function useRealtimeCollection(db, collectionName, isAuthReady) {
  const [data, setData] = useState([]);
  // FIX APPLIED: Only try to construct path if appId is valid
  const collectionPath = appId ? `/artifacts/${appId}/public/data/${collectionName}` : null; 

  useEffect(() => {
    if (!db || !isAuthReady || !collectionPath) return;

    // V8/Compat style collection reference and snapshot listener
    const colRef = firebase.firestore().collection(collectionPath);
    // Note: orderBy is necessary for onSnapshot stability, but relies on Firestore indices
    // If an index error occurs, we would need to remove orderBy and sort in client (JS)
    const q = colRef.orderBy('timestamp', 'asc'); 

    const unsubscribe = q.onSnapshot((snapshot) => {
      const list = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setData(list);
    }, (error) => {
      console.error(`Error fetching ${collectionName}:`, error);
    });

    return () => unsubscribe();
    // Added db, isAuthReady, and collectionPath as dependencies
  }, [db, isAuthReady, collectionPath]);

  return data;
}

function useRealtimeDoc(db, docName, isAuthReady) {
  const [data, setData] = useState({});
  // FIX APPLIED: Only try to construct path if appId is valid
  const docPath = appId ? `/artifacts/${appId}/public/data/config/${docName}` : null;

  useEffect(() => {
    if (!db || !isAuthReady || !docPath) return;

    const docRef = firebase.firestore().doc(docPath);

    const unsubscribe = docRef.onSnapshot((docSnap) => {
      // --- FIX APPLIED HERE: Changed docSnap.exists() to docSnap.exists ---
      if (docSnap.exists) {
        setData(docSnap.data());
      } else {
        // Set a default state if the document doesn't exist
        setData({
          header: "QUALCI IV MEET Sports Portal",
          subheader: "Official Real-Time Tally & Information",
          logoUrl: "https://placehold.co/100x100/3b82f6/ffffff?text=LOGO",
          adminPasswordInput: ''
        });
      }
    }, (error) => {
      console.error(`Error fetching ${docName}:`, error);
    });

    return () => unsubscribe();
  }, [db, isAuthReady, docPath]);

  return data;
}

// --- Admin Controls Component ---
const AdminControls = ({ isAdmin, setIsAdmin, userId }) => {
  const [password, setPassword] = useState('');
  const ADMIN_PASS = "admin123";

  const handleLogin = () => {
    if (password === ADMIN_PASS) {
      setIsAdmin(true);
      setPassword('');
    } else {
      console.error("Invalid Admin Password");
    }
  };

  const handleLogout = () => {
    setIsAdmin(false);
    setPassword('');
  };

  return (
    <div className="bg-gray-800 p-4 text-white rounded-lg shadow-lg mb-6 border border-yellow-500">
      <div className="flex justify-between items-center">
        <p className="text-sm font-semibold">
          <span className="text-yellow-400">User ID:</span> {userId || "Not Signed In"}
        </p>
        <p className="text-sm font-semibold">
          <span className="text-yellow-400">Role:</span> {isAdmin ? "ADMIN" : "GUEST"}
        </p>
      </div>
      <div className="mt-3 flex items-center space-x-3">
        {isAdmin ? (
          <button
            onClick={handleLogout}
            className="bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-4 rounded transition duration-200"
          >
            Admin Logout
          </button>
        ) : (
          <>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Admin Password"
              className="px-3 py-2 border border-gray-600 bg-gray-700 rounded text-white w-full max-w-xs focus:ring-blue-500 focus:border-blue-500"
            />
            <button
              onClick={handleLogin}
              className="bg-yellow-500 hover:bg-yellow-600 text-gray-900 font-bold py-2 px-4 rounded transition duration-200"
            >
              Login
            </button>
            <span className="text-xs text-gray-400 italic">Default: "admin123"</span>
          </>
        )}
      </div>
    </div>
  );
};

// --- Generic CRUD / Editable Item Component ---
const EditableItem = ({ item, collectionName, fields, db, isAdmin, municipalityOptions = [] }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editData, setEditData] = useState(item);
  const [showConfirmDelete, setShowConfirmDelete] = useState(false); // State for inline confirmation

  const handleSave = useCallback(async () => {
    if (!db || !item.id) return;
    const itemRef = firebase.firestore().collection(`/artifacts/${appId}/public/data/${collectionName}`).doc(item.id);
    try {
      await itemRef.update(editData);
      setIsEditing(false);
    } catch (e) {
      console.error("Error updating document:", e);
    }
  }, [db, item.id, collectionName, editData]);

  const handleDelete = useCallback(async () => {
    if (!showConfirmDelete) {
        setShowConfirmDelete(true);
        // Reset confirmation after a few seconds if not clicked
        setTimeout(() => setShowConfirmDelete(false), 3000); 
        return;
    }

    if (!db || !item.id) return;
    const itemRef = firebase.firestore().collection(`/artifacts/${appId}/public/data/${collectionName}`).doc(item.id);
    try {
      await itemRef.delete();
    } catch (e) {
      console.error("Error deleting document:", e);
    } finally {
        setShowConfirmDelete(false);
    }
  }, [db, item.id, collectionName, showConfirmDelete]);

  const renderField = (key, type, label) => {
    if (isEditing) {
      if (key === 'municipality' && collectionName === 'delegates') {
        return (
          <select
            value={editData[key] || ''}
            onChange={(e) => setEditData({ ...editData, [key]: e.target.value })}
            className="w-full bg-gray-50 border border-gray-300 p-2 rounded"
          >
            {municipalityOptions.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        );
      }
      return (
        <input
          type={type}
          value={editData[key] || ''}
          onChange={(e) => setEditData({ ...editData, [key]: type === 'number' ? Number(e.target.value) : e.target.value })}
          className="w-full bg-gray-50 border border-gray-300 p-2 rounded"
          placeholder={label}
        />
      );
    }
    return (
      <span className="font-medium text-gray-800">
        {type === 'url' ? <a href={item[key]} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:text-blue-700 truncate">{item[key]}</a> : item[key]}
      </span>
    );
  };

  return (
    <div className="bg-white p-4 rounded-lg shadow-md border-l-4 border-blue-500 flex flex-col md:flex-row justify-between items-start md:items-center mb-4 transition duration-300 hover:shadow-lg">
      <div className="flex-grow grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 w-full">
        {fields.map(({ key, label, type }) => (
          <div key={key} className="flex flex-col">
            <span className="text-xs font-semibold uppercase text-gray-500">{label}</span>
            {renderField(key, type, label)}
          </div>
        ))}
      </div>

      {isAdmin && (
        <div className="flex space-x-2 mt-3 md:mt-0">
          {isEditing ? (
            <button
              onClick={handleSave}
              className="bg-green-500 hover:bg-green-600 text-white font-bold py-2 px-3 rounded text-sm transition duration-200"
            >
              Save
            </button>
          ) : (
            <button
              onClick={() => setIsEditing(true)}
              className="bg-blue-500 hover:bg-blue-600 text-white font-bold py-2 px-3 rounded text-sm transition duration-200"
            >
              Edit
            </button>
          )}
          {/* Replaced window.confirm with double-click confirmation button */}
          <button
            onClick={handleDelete}
            className={`font-bold py-2 px-3 rounded text-sm transition duration-200 ${showConfirmDelete ? 'bg-orange-500 hover:bg-orange-600' : 'bg-red-500 hover:bg-red-600'} text-white`}
          >
            {showConfirmDelete ? 'Click to Confirm Delete' : 'Delete'}
          </button>
        </div>
      )}
    </div>
  );
};

// --- Generic Add Item Component ---
const AddNewItem = ({ db, collectionName, fields, municipalityOptions = [], buttonLabel = "Add New Item" }) => {
  const initialData = useMemo(() => fields.reduce((acc, field) => ({ ...acc, [field.key]: field.type === 'number' ? 0 : '' }), {}), [fields]);
  const [newItem, setNewItem] = useState(initialData);
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    setNewItem(initialData);
  }, [initialData]);

  const handleInputChange = (key, value, type) => {
    setNewItem({
      ...newItem,
      [key]: type === 'number' ? Number(value) : value
    });
  };

  const handleAdd = async () => {
    if (!db) return;
    try {
      const colRef = firebase.firestore().collection(`/artifacts/${appId}/public/data/${collectionName}`);
      await colRef.add({ ...newItem, timestamp: serverTimestamp() });
      setNewItem(initialData);
      setShowForm(false);
    } catch (e) {
      console.error("Error adding document:", e);
    }
  };

  return (
    <div className="bg-blue-50 p-6 rounded-xl shadow-inner mb-6">
      <button
        onClick={() => setShowForm(!showForm)}
        className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-6 rounded-lg transition duration-300 shadow-md hover:shadow-lg"
      >
        {showForm ? 'Cancel' : buttonLabel}
      </button>

      {showForm && (
        <div className="mt-4 p-4 bg-white rounded-lg border border-blue-200">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
            {fields.map(({ key, label, type }) => (
              <div key={key}>
                <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
                {key === 'municipality' && collectionName === 'delegates' ? (
                  <select
                    value={newItem[key]}
                    onChange={(e) => handleInputChange(key, e.target.value, 'string')}
                    className="w-full bg-gray-50 border border-gray-300 p-2 rounded focus:ring-blue-500 focus:border-blue-500"
                  >
                    <option value="">-- Select Municipality --</option>
                    {municipalityOptions.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                ) : (
                  <input
                    type={type}
                    value={newItem[key]}
                    onChange={(e) => handleInputChange(key, e.target.value, type)}
                    className="w-full bg-gray-50 border border-gray-300 p-2 rounded focus:ring-blue-500 focus:border-blue-500"
                    placeholder={label}
                  />
                )}
              </div>
            ))}
          </div>
          <button
            onClick={handleAdd}
            className="w-full bg-green-500 hover:bg-green-600 text-white font-bold py-2 rounded-lg transition duration-200"
          >
            Add
          </button>
        </div>
      )}
    </div>
  );
};

// --- Tabs Implementation ---

const DelegatesTab = ({ db, delegates, isAdmin }) => {
  const fields = [
    { key: 'name', label: 'Official Name', type: 'text' },
    { key: 'position', label: 'Position', type: 'text' },
    { key: 'municipality', label: 'Municipality', type: 'text' },
    { key: 'logoUrl', label: 'Municipal Logo URL', type: 'url' },
  ];

  // Group delegates by municipality
  const delegatesByMunicipality = useMemo(() => {
    return delegates.reduce((acc, delegate) => {
      const muni = delegate.municipality || 'Unassigned';
      if (!acc[muni]) {
        acc[muni] = {
          delegates: [],
          logoUrl: delegate.logoUrl || 'https://placehold.co/50x50/cccccc/333333?text=N/A'
        };
      }
      acc[muni].delegates.push(delegate);
      return acc;
    }, {});
  }, [delegates]);

  const municipalityOptions = useMemo(() => Object.keys(delegatesByMunicipality), [delegatesByMunicipality]);

  return (
    <div className="space-y-8">
      <h2 className="text-3xl font-extrabold text-gray-900 border-b-2 pb-2">Delegates (Municipal Officials)</h2>

      {isAdmin && (
        <AddNewItem
          db={db}
          collectionName="delegates"
          fields={fields}
          municipalityOptions={municipalityOptions}
          buttonLabel="Add New Delegate"
        />
      )}

      {Object.entries(delegatesByMunicipality).sort(([a], [b]) => a.localeCompare(b)).map(([municipality, data]) => (
        <div key={municipality} className="bg-white p-6 rounded-xl shadow-lg border border-gray-200">
          <div className="flex items-center space-x-4 mb-4 border-b pb-3">
            <img
              src={data.logoUrl}
              alt={`${municipality} Logo`}
              className="w-12 h-12 object-contain rounded-full border-2 p-1"
              onError={(e) => { e.target.onerror = null; e.target.src = "https://placehold.co/50x50/cccccc/333333?text=Logo" }}
            />
            <h3 className="text-2xl font-bold text-blue-600">{municipality}</h3>
          </div>
          <div className="space-y-3">
            {data.delegates
              .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
              .map((delegate) => (
                <EditableItem
                  key={delegate.id}
                  item={delegate}
                  collectionName="delegates"
                  fields={fields}
                  db={db}
                  isAdmin={isAdmin}
                  municipalityOptions={municipalityOptions}
                />
              ))}
          </div>
        </div>
      ))}
      {!delegates.length && <p className="text-center text-gray-500 italic">No delegates records found.</p>}
    </div>
  );
};

const MedalTallyTab = ({ db, medalTally, isAdmin }) => {
  const fields = [
    { key: 'municipality', label: 'Municipality', type: 'text' },
    { key: 'gold', label: 'Gold', type: 'number' },
    { key: 'silver', label: 'Silver', type: 'number' },
    { key: 'bronze', label: 'Bronze', type: 'number' },
  ];

  const sortedTally = useMemo(() => {
    return [...medalTally].sort((a, b) => {
      // Sort by total medals, then gold, then silver, then bronze
      const scoreA = (a.gold || 0) + (a.silver || 0) + (a.bronze || 0);
      const scoreB = (b.gold || 0) + (b.silver || 0) + (b.bronze || 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      if (b.gold !== a.gold) return b.gold - a.gold;
      if (b.silver !== a.silver) return b.silver - a.silver;
      return b.bronze - a.bronze;
    });
  }, [medalTally]);

  return (
    <div className="space-y-6">
      <h2 className="text-3xl font-extrabold text-gray-900 border-b-2 pb-2">Official Medal Tally</h2>

      {isAdmin && (
        <AddNewItem
          db={db}
          collectionName="medalTally"
          fields={fields}
          buttonLabel="Add New Municipality Tally"
        />
      )}

      <div className="bg-white p-6 rounded-xl shadow-lg overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Rank</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Municipality</th>
              <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider text-yellow-600">Gold</th>
              <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider text-gray-400">Silver</th>
              <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider text-yellow-800">Bronze</th>
              <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">Total</th>
              {isAdmin && <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {sortedTally.map((item, index) => (
              <tr key={item.id} className="hover:bg-blue-50 transition duration-150">
                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{index + 1}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700 font-semibold">{item.municipality}</td>
                <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-bold text-yellow-600">{item.gold || 0}</td>
                <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-bold text-gray-400">{item.silver || 0}</td>
                <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-bold text-yellow-800">{item.bronze || 0}</td>
                <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-extrabold text-blue-600">{(item.gold || 0) + (item.silver || 0) + (item.bronze || 0)}</td>
                {isAdmin && (
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <EditableItem
                      item={item}
                      collectionName="medalTally"
                      fields={fields}
                      db={db}
                      isAdmin={isAdmin}
                    />
                  </td>
                )}
              </tr>
            ))}
            {!medalTally.length && (
              <tr><td colSpan={isAdmin ? 7 : 6} className="text-center py-6 text-gray-500 italic">No medal tally recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const CertificatesTab = ({ db, certificates, isAdmin }) => {
  const fields = [
    { key: 'title', label: 'Certificate Title', type: 'text' },
    { key: 'description', label: 'Description', type: 'text' },
    { key: 'fileUrl', label: 'Download File URL (PDF/Image)', type: 'url' },
    { key: 'type', label: 'Type (e.g., Attendance, Participation)', type: 'text' },
  ];

  return (
    <div className="space-y-6">
      <h2 className="text-3xl font-extrabold text-gray-900 border-b-2 pb-2">Certificates</h2>

      {isAdmin && (
        <AddNewItem
          db={db}
          collectionName="certificates"
          fields={fields}
          buttonLabel="Upload New Certificate Template"
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {certificates.map((cert) => (
          <div key={cert.id} className="bg-white p-6 rounded-xl shadow-lg border border-gray-200 flex flex-col justify-between">
            <div>
              <h3 className="text-xl font-bold text-blue-600 mb-2">{cert.title}</h3>
              <p className="text-sm text-gray-500 mb-3 uppercase font-semibold">{cert.type}</p>
              <p className="text-gray-700 mb-4">{cert.description}</p>
            </div>

            <div className="flex justify-between items-end">
              <a
                href={cert.fileUrl}
                download
                target="_blank"
                rel="noopener noreferrer"
                className="bg-green-500 hover:bg-green-600 text-white font-bold py-2 px-4 rounded transition duration-200 text-sm shadow-md"
              >
                Download Certificate
              </a>

              {isAdmin && (
                <div className="flex space-x-2">
                  <EditableItem
                    item={cert}
                    collectionName="certificates"
                    fields={fields}
                    db={db}
                    isAdmin={isAdmin}
                  />
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      {!certificates.length && <p className="text-center text-gray-500 italic">No certificates available for download.</p>}
    </div>
  );
};

// --- Generic Tabs for Events, Schedules, Star Athletes, Team Standings ---
const DynamicTab = ({ db, data, isAdmin, collectionName, title, fields }) => (
  <div className="space-y-6">
    <h2 className="text-3xl font-extrabold text-gray-900 border-b-2 pb-2">{title}</h2>

    {isAdmin && (
      <AddNewItem
        db={db}
        collectionName={collectionName}
        fields={fields}
        buttonLabel={`Add New ${title.slice(0, -1)}`}
      />
    )}

    <div className="space-y-4">
      {data.map((item) => (
        <EditableItem
          key={item.id}
          item={item}
          collectionName={collectionName}
          fields={fields}
          db={db}
          isAdmin={isAdmin}
        />
      ))}
      {!data.length && <p className="text-center text-gray-500 italic">No {title.toLowerCase()} recorded yet.</p>}
    </div>
  </div>
);

// --- Main App Component ---
const App = () => {
  const { db, userId, isAuthReady, isAdmin, setIsAdmin } = useFirebase();
  const portalConfig = useRealtimeDoc(db, 'portalConfig', isAuthReady);

  const [activeTab, setActiveTab] = useState('delegates');
  const [isEditingHeader, setIsEditingHeader] = useState(false);
  const [headerData, setHeaderData] = useState({});

  // Fetch all collections data
  const delegates = useRealtimeCollection(db, 'delegates', isAuthReady);
  const medalTally = useRealtimeCollection(db, 'medalTally', isAuthReady);
  const events = useRealtimeCollection(db, 'events', isAuthReady);
  const starAthletes = useRealtimeCollection(db, 'starAthletes', isAuthReady);
  const schedules = useRealtimeCollection(db, 'schedules', isAuthReady);
  const certificates = useRealtimeCollection(db, 'certificates', isAuthReady);
  const teamStandings = useRealtimeCollection(db, 'teamStandings', isAuthReady);

  // Update local state when Firestore data changes
  useEffect(() => {
    if (portalConfig) {
      setHeaderData({
        header: portalConfig.header || "QUALCI IV MEET Sports Portal",
        subheader: portalConfig.subheader || "Official Real-Time Tally & Information",
        logoUrl: portalConfig.logoUrl || "https://placehold.co/100x100/3b82f6/ffffff?text=LOGO",
      });
    }
  }, [portalConfig]);

  // Handle Header Save
  const handleHeaderSave = async () => {
    if (!db) return;
    const configRef = firebase.firestore().doc(`/artifacts/${appId}/public/data/config/portalConfig`);
    try {
      await configRef.set(headerData, { merge: true });
      setIsEditingHeader(false);
    } catch (e) {
      console.error("Error saving portal config:", e);
    }
  };

  const tabs = [
    { id: 'delegates', label: 'Delegates', component: DelegatesTab, data: delegates },
    { id: 'medalTally', label: 'Medal Tally', component: MedalTallyTab, data: medalTally },
    { id: 'events', label: 'Events', component: DynamicTab, data: events, fields: [{ key: 'name', label: 'Event Name', type: 'text' }, { key: 'category', label: 'Category', type: 'text' }, { key: 'status', label: 'Status', type: 'text' }], title: 'Events List' },
    { id: 'schedules', label: 'Schedules', component: DynamicTab, data: schedules, fields: [{ key: 'game', label: 'Game', type: 'text' }, { key: 'time', label: 'Time', type: 'text' }, { key: 'venue', label: 'Venue', type: 'text' }], title: 'Game Schedules' },
    { id: 'starAthletes', label: 'Star Athletes', component: DynamicTab, data: starAthletes, fields: [{ key: 'name', label: 'Athlete Name', type: 'text' }, { key: 'sport', label: 'Sport', type: 'text' }, { key: 'municipality', label: 'Municipality', type: 'text' }], title: 'Star Athletes' },
    { id: 'teamStandings', label: 'Team Standings', component: DynamicTab, data: teamStandings, fields: [{ key: 'team', label: 'Team Name', type: 'text' }, { key: 'wins', label: 'Wins', type: 'number' }, { key: 'losses', label: 'Losses', type: 'number' }], title: 'Team Standings' },
    { id: 'certificates', label: 'Certificates', component: CertificatesTab, data: certificates },
  ];

  // Map tab IDs to data/props for rendering
  const tabProps = {
    delegates: { db, delegates, isAdmin },
    medalTally: { db, medalTally, isAdmin },
    certificates: { db, certificates, isAdmin },
    events: { db, data: events, isAdmin, collectionName: 'events', title: 'Events List', fields: tabs.find(t => t.id === 'events').fields },
    schedules: { db, data: schedules, isAdmin, collectionName: 'schedules', title: 'Game Schedules', fields: tabs.find(t => t.id === 'schedules').fields },
    starAthletes: { db, data: starAthletes, isAdmin, collectionName: 'starAthletes', title: 'Star Athletes', fields: tabs.find(t => t.id === 'starAthletes').fields },
    teamStandings: { db, data: teamStandings, isAdmin, collectionName: 'teamStandings', title: 'Team Standings', fields: tabs.find(t => t.id === 'teamStandings').fields },
  };

  const ActiveComponent = tabs.find(t => t.id === activeTab)?.component;
  const currentProps = tabProps[activeTab];

  if (!isAuthReady) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-100"><div className="text-xl font-semibold text-gray-700">Loading Portal...</div></div>;
  }

  return (
    <div className="min-h-screen bg-gray-100 font-sans">
      <header className="bg-white shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <img
                src={headerData.logoUrl}
                alt="Portal Logo"
                className="w-20 h-20 object-contain rounded-full border-2 border-blue-600 p-1"
                onError={(e) => { e.target.onerror = null; e.target.src = "https://placehold.co/80x80/3b82f6/ffffff?text=LOGO" }}
              />
              <div>
                {isEditingHeader && isAdmin ? (
                  <input
                    type="text"
                    value={headerData.header}
                    onChange={(e) => setHeaderData({ ...headerData, header: e.target.value })}
                    className="text-3xl font-extrabold text-gray-900 border-b-2 focus:outline-none focus:border-blue-500 w-full"
                  />
                ) : (
                  <h1 className="text-3xl font-extrabold text-gray-900">{headerData.header}</h1>
                )}

                {isEditingHeader && isAdmin ? (
                  <input
                    type="text"
                    value={headerData.subheader}
                    onChange={(e) => setHeaderData({ ...headerData, subheader: e.target.value })}
                    className="text-lg font-medium text-blue-600 mt-1 border-b focus:outline-none focus:border-blue-500 w-full"
                  />
                ) : (
                  <p className="text-lg font-medium text-blue-600 mt-1">{headerData.subheader}</p>
                )}
                {isAdmin && isEditingHeader && (
                  <input
                    type="url"
                    value={headerData.logoUrl}
                    onChange={(e) => setHeaderData({ ...headerData, logoUrl: e.target.value })}
                    placeholder="Logo URL"
                    className="text-sm mt-2 border p-1 rounded w-full"
                  />
                )}
              </div>
            </div>

            {/* Header Admin Controls */}
            {isAdmin && (
              <div className="flex space-x-2">
                {isEditingHeader ? (
                  <button
                    onClick={handleHeaderSave}
                    className="bg-green-500 hover:bg-green-600 text-white font-bold py-2 px-4 rounded transition duration-200 shadow-md"
                  >
                    Save
                  </button>
                ) : (
                  <button
                    onClick={() => setIsEditingHeader(true)}
                    className="bg-blue-500 hover:bg-blue-600 text-white font-bold py-2 px-4 rounded transition duration-200 shadow-md"
                  >
                    Edit Header
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <AdminControls isAdmin={isAdmin} setIsAdmin={setIsAdmin} userId={userId} />

        {/* Tab Navigation */}
        <div className="mb-6 border-b border-gray-300 overflow-x-auto">
          <nav className="flex space-x-4">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 px-4 text-sm font-semibold transition duration-200 whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'text-blue-600 border-b-4 border-blue-600'
                    : 'text-gray-500 hover:text-gray-700 hover:border-b-2 hover:border-gray-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Tab Content */}
        <div className="p-6 bg-white rounded-xl shadow-2xl">
          {ActiveComponent && <ActiveComponent {...currentProps} />}
        </div>
      </div>
    </div>
  );
};

export default App;