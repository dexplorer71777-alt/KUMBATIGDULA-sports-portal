import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, onSnapshot, collection, query, where, getDocs, updateDoc, arrayUnion, arrayRemove, setDoc, serverTimestamp, increment } from 'firebase/firestore';
import { Shield, Home, Users, BarChart, Trophy, Settings, Loader, X, ChevronDown, CheckCircle, AlertTriangle, MessageSquare, Plus, Send } from 'lucide-react';

// ====================================================================
// !!! CRITICAL: FIREBASE CONFIGURATION !!!
// The code below defines a placeholder config for local development.
// When running in the Canvas environment (where this error is occurring), 
// it will automatically use the secure environment variables provided instead.
// ====================================================================
const appId = 'qualci-sports-portal-app-id'; // Use a consistent identifier

// Placeholder configuration for local testing ONLY.
const YOUR_FIREBASE_CONFIG = {
    // IMPORTANT: Replace these values with your actual config from the Firebase Console
    apiKey: "YOUR_API_KEY_HERE",
    authDomain: "your-project-id.firebaseapp.com",
    projectId: "your-project-id",
    storageBucket: "your-project-id.appspot.com",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_WEB_APP_ID" 
};

// Helper function to handle exponential backoff for API calls
const withExponentialBackoff = async (fn, retries = 5, delay = 1000) => {
    for (let i = 0; i < retries; i++) {
        try {
            return await fn();
        } catch (error) {
            if (i === retries - 1) {
                console.error("Max retries reached. Failing.", error);
                throw error;
            }
            console.warn(`Attempt ${i + 1} failed. Retrying in ${delay}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            delay *= 2;
        }
    }
};

const App = () => {
    const [db, setDb] = useState(null);
    const [auth, setAuth] = useState(null);
    const [userId, setUserId] = useState(null);
    const [isAuthReady, setIsAuthReady] = useState(false);
    const [activeView, setActiveView] = useState('home');
    const [globalMessage, setGlobalMessage] = useState({ text: '', type: 'info' });
    const [challenges, setChallenges] = useState([]);
    const [teamChat, setTeamChat] = useState([]);
    const [users, setUsers] = useState({});
    const [leaderboard, setLeaderboard] = useState([]);
    const [newChatMessage, setNewChatMessage] = useState('');
    const [teamId, setTeamId] = useState('TeamA'); // Hardcode a team for simplicity in this example

    // Utility function to display temporary messages
    const showMessage = useCallback((text, type = 'info') => {
        setGlobalMessage({ text, type });
        setTimeout(() => setGlobalMessage({ text: '', type: 'info' }), 5000);
    }, []);

    // 1. Firebase Initialization and Authentication
    useEffect(() => {
        let configToUse = YOUR_FIREBASE_CONFIG;
        let tokenToUse = null;

        // --- Environment Variable Check (FIX for API Key Not Valid) ---
        const envConfigString = typeof __firebase_config !== 'undefined' ? __firebase_config : null;
        const envAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

        if (envConfigString) {
            try {
                // Prioritize and use the environment configuration (mandatory for Canvas)
                configToUse = JSON.parse(envConfigString);
                tokenToUse = envAuthToken;
                console.log("Using Canvas environment configuration for Firebase.");
            } catch (e) {
                console.error("Failed to parse __firebase_config (JSON error), falling back to placeholder.", e);
            }
        } else {
            console.log("Using hardcoded placeholder configuration. Remember to update YOUR_FIREBASE_CONFIG for local development.");
        }
        // ----------------------------------------------------------------

        if (Object.keys(configToUse).length === 0 || !configToUse.apiKey || configToUse.apiKey === "YOUR_API_KEY_HERE") {
            showMessage("ERROR: Firebase configuration is invalid or missing the API Key.", "error");
            setIsAuthReady(true);
            return;
        }

        const app = initializeApp(configToUse); // Use the determined config
        const firestore = getFirestore(app);
        const authService = getAuth(app);

        setDb(firestore);
        setAuth(authService);
        
        // Sign in logic
        const authenticate = async () => {
            if (!authService) return; // Ensure auth service is defined

            try {
                if (tokenToUse) { // Use determined token
                    await signInWithCustomToken(authService, tokenToUse);
                } else {
                    await signInAnonymously(authService);
                }
            } catch (error) {
                console.error("Firebase authentication failed:", error);
                showMessage(`Authentication failed: ${error.message}`, "error");
            }
        };

        const unsubscribe = onAuthStateChanged(authService, (user) => {
            if (user) {
                setUserId(user.uid);
                setIsAuthReady(true);
            } else {
                authenticate();
            }
        });

        // Cleanup
        return () => unsubscribe();
    }, []);

    // 2. Data Fetching (Runs only when Auth is Ready)
    useEffect(() => {
        // IMPORTANT: Ensure db and userId are available before attaching listeners
        if (!isAuthReady || !db || !userId) return;

        console.log(`User ID: ${userId} - Starting Firestore listeners...`);

        // ====================================================
        // Firestore Path Definitions
        // Public (Shared data across all users)
        const teamChatPath = `artifacts/${appId}/public/data/team_chat`;
        const challengesPath = `artifacts/${appId}/public/data/challenges`;
        const leaderboardPath = `artifacts/${appId}/public/data/leaderboard`;
        const usersPath = `artifacts/${appId}/public/data/users`;
        // ====================================================

        // User Data Listener (For showing current user info/team)
        const userRef = doc(db, usersPath, userId);
        const unsubscribeUser = onSnapshot(userRef, (docSnap) => {
            if (docSnap.exists()) {
                const data = docSnap.data();
                setTeamId(data.teamId || 'TeamA');
                // Could update local state about user, e.g., points, etc.
            } else {
                // Ensure the user profile exists on first login (uses setDoc for idempotent creation)
                setDoc(userRef, { 
                    userId: userId, 
                    teamId: teamId, 
                    points: 0,
                    lastLogin: serverTimestamp()
                }, { merge: true }).catch(e => console.error("Error creating user profile:", e));
            }
        }, (error) => console.error("User Snapshot Error:", error));


        // Team Chat Listener
        const chatQ = query(collection(db, teamChatPath), where("teamId", "==", teamId));
        const unsubscribeChat = onSnapshot(chatQ, (snapshot) => {
            const messages = snapshot.docs
                .map(doc => ({ id: doc.id, ...doc.data() }))
                .sort((a, b) => (a.timestamp?.seconds || 0) - (b.timestamp?.seconds || 0));
            setTeamChat(messages);
        }, (error) => console.error("Chat Snapshot Error:", error));

        // Challenges Listener
        const challengesQ = query(collection(db, challengesPath));
        const unsubscribeChallenges = onSnapshot(challengesQ, (snapshot) => {
            setChallenges(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
        }, (error) => console.error("Challenges Snapshot Error:", error));
        
        // Leaderboard Listener
        const leaderboardQ = query(collection(db, usersPath));
        const unsubscribeLeaderboard = onSnapshot(leaderboardQ, (snapshot) => {
            const data = snapshot.docs
                .map(doc => ({ id: doc.id, ...doc.data() }))
                .sort((a, b) => b.points - a.points); // Client-side sort
            setLeaderboard(data);
        }, (error) => console.error("Leaderboard Snapshot Error:", error));

        return () => {
            unsubscribeChat();
            unsubscribeChallenges();
            unsubscribeUser();
            unsubscribeLeaderboard();
        };

    }, [isAuthReady, db, userId, teamId]); // Depend on teamId for chat filtering

    // ----------------------------------------------------
    // ACTIONS
    // ----------------------------------------------------

    const handleSendMessage = async () => {
        if (!newChatMessage.trim() || !db || !userId) return;

        const chatRef = collection(db, `artifacts/${appId}/public/data/team_chat`);
        
        try {
            await withExponentialBackoff(() => setDoc(doc(chatRef), {
                userId: userId,
                teamId: teamId,
                text: newChatMessage.trim(),
                timestamp: serverTimestamp(),
            }));
            setNewChatMessage('');
        } catch (error) {
            showMessage(`Failed to send message: ${error.message}`, "error");
        }
    };

    const handleChallengeAction = async (challengeId, action) => {
        if (!db || !userId) return;
        
        const challengeRef = doc(db, `artifacts/${appId}/public/data/challenges`, challengeId);
        const userRef = doc(db, `artifacts/${appId}/public/data/users`, userId);
        const challenge = challenges.find(c => c.id === challengeId);
        
        if (!challenge) return;

        try {
            if (action === 'complete') {
                // Check if already completed (simple check against local state)
                if (challenge.completedBy && challenge.completedBy.includes(userId)) {
                    showMessage("Challenge already completed!", "warning");
                    return;
                }
                
                // 1. Add user to completedBy array in challenge document
                await withExponentialBackoff(() => updateDoc(challengeRef, {
                    completedBy: arrayUnion(userId)
                }));

                // 2. Update user points
                await withExponentialBackoff(() => updateDoc(userRef, {
                    points: increment(challenge.points)
                }));
                
                showMessage(`Challenge '${challenge.title}' marked complete! +${challenge.points} Points`, "success");

            } else if (action === 'undo') {
                // 1. Remove user from completedBy array
                await withExponentialBackoff(() => updateDoc(challengeRef, {
                    completedBy: arrayRemove(userId)
                }));
                
                // 2. Update user points (decrement)
                await withExponentialBackoff(() => updateDoc(userRef, {
                    points: increment(-challenge.points)
                }));
                
                showMessage(`Completion for '${challenge.title}' undone.`, "info");
            }
        } catch (error) {
            showMessage(`Challenge action failed: ${error.message}`, "error");
        }
    };
    

    // ----------------------------------------------------
    // COMPONENTS / RENDER LOGIC
    // ----------------------------------------------------
    
    // Header for the main app container
    const Header = () => (
        <header className="flex justify-between items-center p-4 bg-gray-900 shadow-2xl text-white sticky top-0 z-10 border-b border-indigo-700">
            <div className="flex items-center space-x-3">
                <Trophy className="w-6 h-6 text-yellow-400 animate-pulse" />
                <h1 className="text-xl font-bold font-inter tracking-wider">
                    {activeView.toUpperCase()} | KUMBATIGDULA
                </h1>
            </div>
            <div className="text-sm font-mono text-gray-400 bg-gray-800 p-1 px-2 rounded-full hidden sm:block">
                User ID: <span className="text-blue-400 break-all">{userId || 'Loading...'}</span>
            </div>
        </header>
    );

    // Sidebar Navigation
    const Sidebar = () => (
        <nav className="w-16 sm:w-20 md:w-56 bg-gray-800 text-white flex flex-col space-y-2 p-4 pt-6 flex-shrink-0 shadow-2xl">
            {['home', 'challenges', 'leaderboard', 'chat'].map(view => {
                const isActive = activeView === view;
                const Icon = {
                    home: Home,
                    challenges: Shield,
                    leaderboard: BarChart,
                    chat: MessageSquare,
                }[view];
                const label = view.charAt(0).toUpperCase() + view.slice(1);

                return (
                    <button
                        key={view}
                        onClick={() => setActiveView(view)}
                        className={`flex items-center p-2 rounded-xl transition-all duration-300 
                            ${isActive 
                                ? 'bg-indigo-600 text-white shadow-xl shadow-indigo-800/50 transform scale-105' 
                                : 'text-gray-300 hover:bg-gray-700 hover:text-white hover:scale-[1.02]'}
                            focus:outline-none focus:ring-4 focus:ring-indigo-500`}
                    >
                        <Icon className="w-6 h-6 flex-shrink-0" />
                        <span className="hidden md:block ml-3 font-medium">{label}</span>
                    </button>
                );
            })}
        </nav>
    );

    // Global Message Component
    const GlobalMessage = () => {
        if (!globalMessage.text) return null;
        
        let bgColor = 'bg-blue-500';
        let Icon = AlertTriangle;

        switch (globalMessage.type) {
            case 'success': bgColor = 'bg-green-500'; Icon = CheckCircle; break;
            case 'error': bgColor = 'bg-red-500'; Icon = X; break;
            case 'warning': bgColor = 'bg-yellow-500'; Icon = AlertTriangle; break;
            default: bgColor = 'bg-blue-500'; Icon = MessageSquare;
        }

        return (
            <div className={`fixed bottom-4 right-4 p-4 rounded-xl shadow-2xl text-white flex items-center space-x-3 transition-opacity duration-300 z-50 ${bgColor}`}>
                <Icon className="w-5 h-5" />
                <p className="font-semibold">{globalMessage.text}</p>
            </div>
        );
    };

    // View Components
    const HomeView = () => (
        <div className="p-6 space-y-10">
            <h2 className="text-4xl font-extrabold text-gray-900 border-b pb-2">Dashboard Overview</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard title="My Team" value={teamId} icon={Users} color="bg-indigo-500" from="from-indigo-600" to="to-indigo-400" />
                <StatCard title="My Points" value={leaderboard.find(u => u.id === userId)?.points || 0} icon={Trophy} color="bg-yellow-500" from="from-yellow-500" to="to-orange-400" />
                <StatCard title="Challenges" value={challenges.length} icon={Shield} color="bg-green-500" from="from-green-600" to="to-teal-500" />
                <StatCard title="Team Chat" value={`${teamChat.length} Messages`} icon={MessageSquare} color="bg-blue-500" from="from-blue-600" to="to-sky-400" />
            </div>

            <div className="bg-white p-8 rounded-2xl shadow-2xl border border-gray-200">
                <h3 className="text-2xl font-bold mb-4 text-gray-800 flex items-center">
                    <AlertTriangle className="w-6 h-6 mr-3 text-red-500" />
                    Important Announcements
                </h3>
                <p className="text-gray-600 leading-relaxed">
                    The next inter-team event, the **"Qualci-IV Ultimate Meet,"** is scheduled for October 15th. This event will feature several new challenges and significant point bonuses. Ensure your team is prepared! Please check the Challenges tab for pre-event tasks and mandatory preparation checkpoints.
                </p>
                <button 
                    onClick={() => setActiveView('challenges')}
                    className="mt-6 px-6 py-3 bg-indigo-600 text-white font-bold rounded-xl shadow-lg hover:bg-indigo-700 transition-all transform hover:scale-[1.01] focus:outline-none focus:ring-4 focus:ring-indigo-500/50"
                >
                    View Event Details
                </button>
            </div>
        </div>
    );

    const StatCard = ({ title, value, icon: Icon, from, to }) => (
        <div className={`p-6 rounded-2xl shadow-xl text-white bg-gradient-to-br ${from} ${to} flex items-center space-x-4 transform transition-all duration-300 hover:scale-[1.02] hover:shadow-2xl`}>
            <div className="p-4 bg-black bg-opacity-10 rounded-full backdrop-blur-sm">
                <Icon className="w-8 h-8" />
            </div>
            <div>
                <p className="text-sm font-medium opacity-90 uppercase tracking-wide">{title}</p>
                <p className="text-3xl font-extrabold mt-1">{value}</p>
            </div>
        </div>
    );

    const ChallengesView = () => (
        <div className="p-6 space-y-8">
            <h2 className="text-4xl font-extrabold text-gray-900 border-b pb-2">Event Challenges</h2>
            <div className="space-y-4">
                {challenges.length === 0 ? (
                    <div className="text-center p-10 bg-white rounded-xl shadow-lg">
                        <Shield className="w-10 h-10 text-gray-400 mx-auto mb-4" />
                        <p className="text-gray-500 font-medium">No challenges currently available. Check back soon!</p>
                    </div>
                ) : (
                    challenges.map(challenge => {
                        const isCompleted = challenge.completedBy?.includes(userId);
                        const pointsText = `${challenge.points} Points`;

                        return (
                            <div key={challenge.id} className="bg-white p-5 rounded-xl shadow-lg border-l-8 border-indigo-500 flex flex-col md:flex-row justify-between items-start md:items-center transition-all duration-300 hover:shadow-2xl hover:border-indigo-600">
                                <div className="flex-1">
                                    <h3 className="text-xl font-bold text-gray-800">{challenge.title}</h3>
                                    <p className="text-sm text-gray-500 mt-1 mb-3">{challenge.description}</p>
                                    <span className={`inline-block text-xs font-bold px-3 py-1 rounded-full ${isCompleted ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                                        {isCompleted ? <><CheckCircle className="w-3 h-3 inline mr-1" /> Completed</> : pointsText}
                                    </span>
                                </div>
                                <button
                                    onClick={() => handleChallengeAction(challenge.id, isCompleted ? 'undo' : 'complete')}
                                    disabled={!userId || !db}
                                    className={`mt-4 md:mt-0 px-6 py-2 text-sm font-bold rounded-xl shadow-md transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed ${
                                        isCompleted 
                                            ? 'bg-red-500 text-white hover:bg-red-600 shadow-red-500/40' 
                                            : 'bg-indigo-500 text-white hover:bg-indigo-600 shadow-indigo-500/40'
                                    }`}
                                >
                                    {isCompleted ? 'Undo Completion' : 'Mark Complete'}
                                </button>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );

    const LeaderboardView = () => (
        <div className="p-6 space-y-8">
            <h2 className="text-4xl font-extrabold text-gray-900 border-b pb-2">Global Leaderboard</h2>
            <div className="bg-white rounded-2xl shadow-2xl overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                        <tr>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Rank</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">User ID</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Team</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Points</th>
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-100">
                        {leaderboard.map((user, index) => (
                            <tr key={user.id} className={`${user.id === userId ? 'bg-yellow-100 font-bold hover:bg-yellow-200' : 'hover:bg-indigo-50'} transition-colors`}>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 font-mono">#{index + 1}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700 break-all">{user.id}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{user.teamId || 'N/A'}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-indigo-600 font-extrabold">{user.points || 0}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );

    const ChatView = () => (
        <div className="p-6 flex flex-col h-full overflow-hidden">
            <h2 className="text-4xl font-extrabold text-gray-900 mb-6 border-b pb-2">Team {teamId} Chat</h2>
            
            {/* Chat Messages Area */}
            <div className="flex-1 overflow-y-auto space-y-4 pr-3 bg-gray-50 p-4 rounded-2xl mb-4 shadow-inner border border-gray-200">
                {teamChat.length === 0 ? (
                    <p className="text-center text-gray-500 mt-10 italic">Start the conversation!</p>
                ) : (
                    teamChat.map((msg, index) => {
                        const isMe = msg.userId === userId;
                        const time = msg.timestamp ? new Date(msg.timestamp.seconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '...';
                        
                        return (
                            <div key={msg.id || index} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                                <div className={`max-w-xs sm:max-w-md p-3 rounded-2xl shadow-lg transition-all ${isMe 
                                    ? 'bg-indigo-600 text-white rounded-br-sm' 
                                    : 'bg-white text-gray-800 rounded-tl-sm border border-gray-200'}`}>
                                    {!isMe && <p className="text-xs font-bold mb-1 text-indigo-300">{msg.userId.substring(0, 8)}...</p>}
                                    <p className="text-sm break-words leading-relaxed">{msg.text}</p>
                                    <span className={`block text-right mt-1 text-xs font-mono ${isMe ? 'text-indigo-200' : 'text-gray-400'}`}>{time}</span>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
            
            {/* Message Input */}
            <div className="flex space-x-3 mt-4 flex-shrink-0">
                <input
                    type="text"
                    placeholder="Type a message..."
                    value={newChatMessage}
                    onChange={(e) => setNewChatMessage(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                    disabled={!db || !userId}
                    className="flex-1 p-3 border border-gray-300 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 disabled:bg-gray-100 shadow-inner"
                />
                <button
                    onClick={handleSendMessage}
                    disabled={!newChatMessage.trim() || !db || !userId}
                    className="p-3 bg-indigo-600 text-white rounded-xl shadow-lg hover:bg-indigo-700 transition-colors disabled:bg-indigo-400 transform hover:scale-[1.05]"
                >
                    <Send className="w-5 h-5" />
                </button>
            </div>
        </div>
    );

    // Main Content Renderer
    const renderView = () => {
        if (!isAuthReady) {
            return (
                <div className="flex flex-col items-center justify-center h-full text-gray-500 p-8">
                    <Loader className="w-12 h-12 animate-spin mb-4 text-indigo-500" />
                    <p className="text-xl font-semibold">Connecting to Firebase...</p>
                    <p className="text-sm mt-2">Authenticating user and loading data securely.</p>
                </div>
            );
        }

        switch (activeView) {
            case 'home': return <HomeView />;
            case 'challenges': return <ChallengesView />;
            case 'leaderboard': return <LeaderboardView />;
            case 'chat': return <ChatView />;
            default: return <HomeView />;
        }
    };

    // Main App Structure
    return (
        // Added a subtle radial gradient background to the whole app container
        <div className="min-h-screen bg-gradient-to-br from-gray-50 via-gray-100 to-gray-200 flex flex-col font-inter">
            <GlobalMessage />
            <Header />
            <div className="flex flex-1 overflow-hidden">
                <Sidebar />
                <main className="flex-1 overflow-y-auto p-0">
                    <div className="h-full w-full">
                        {renderView()}
                    </div>
                </main>
            </div>
            {/* Displaying user ID for easy debugging/sharing */}
            <footer className="bg-gray-900 text-gray-500 text-xs p-1 text-center font-mono border-t border-indigo-700">
                App ID: {appId} | Team: {teamId}
            </footer>
        </div>
    );
};

export default App;
