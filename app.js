const videoElement = document.getElementById('video');
const canvasElement = document.getElementById('canvas');
const canvasCtx = canvasElement.getContext('2d');
const startBtn = document.getElementById('start-btn');
const stopBtn = document.getElementById('stop-btn');
const detectedEmoji = document.getElementById('detected-emoji');
const gestureName = document.getElementById('gesture-name');
const emojiOverlaysContainer = document.getElementById('emoji-overlays-container');
const statusText = document.getElementById('status-text');
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

let camera = null;
let hands = null;
let currentGesture = null;
let overlayElements = []; // Array to store overlay elements for each hand
let lastSpokenGesture = null; // Track last spoken gesture to avoid repetition
let speechSynthesis = window.speechSynthesis;
let recognition = null;
let voiceEnabled = false;
let overlayScaleFactor = 1;

// Initialize MediaPipe Hands
function initializeHands() {
    hands = new Hands({
        locateFile: (file) => {
            return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
        }
    });

    hands.setOptions({
        maxNumHands: 2,
        modelComplexity: 1,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
    });

    hands.onResults(onResults);
}

// Process hand detection results
function onResults(results) {
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        // Draw hand landmarks with green theme
        for (const landmarks of results.multiHandLandmarks) {
            drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, { color: '#00ff41', lineWidth: 2 });
            drawLandmarks(canvasCtx, landmarks, { color: '#00ff41', lineWidth: 1, radius: 3 });
        }

        // Ensure we have enough overlay elements for all detected hands
        ensureOverlayElements(results.multiHandLandmarks.length);

        // Process each hand separately
        let primaryGesture = null;
        for (let i = 0; i < results.multiHandLandmarks.length; i++) {
            const landmarks = results.multiHandLandmarks[i];
            const handedness = results.multiHandedness[i];
            const gesture = detectGesture(landmarks, handedness);
            
            // Update overlay for this hand
            updateEmojiOverlay(landmarks, gesture, i);
            
            // Use first hand's gesture for the main display
            if (i === 0) {
                primaryGesture = gesture;
            }
        }
        
        // Update main emoji display with primary hand gesture
        if (primaryGesture) {
            updateEmoji(primaryGesture);
            speakGesture(primaryGesture);
        }
        
        // Update status
        updateStatus('ACTIVE', results.multiHandLandmarks.length);
        
        // Hide overlays for hands that are no longer detected
        hideUnusedOverlays(results.multiHandLandmarks.length);
    } else {
        updateEmoji({ emoji: '👋', name: 'AWAITING INPUT' });
        hideAllOverlays();
        updateStatus('STANDBY', 0);
        lastSpokenGesture = null; // Reset when no hands detected
    }

    canvasCtx.restore();
}

// Detect gesture based on hand landmarks
function detectGesture(landmarks, handedness) {
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const thumbMcp = landmarks[2];
    const indexTip = landmarks[8];
    const indexPip = landmarks[6];
    const indexMcp = landmarks[5];
    const middleTip = landmarks[12];
    const middlePip = landmarks[10];
    const middleMcp = landmarks[9];
    const ringTip = landmarks[16];
    const ringPip = landmarks[14];
    const pinkyTip = landmarks[20];
    const pinkyPip = landmarks[18];
    const wrist = landmarks[0];

    // Calculate distances
    const thumbExtended = thumbTip.y < thumbIp.y;
    const indexExtended = indexTip.y < indexPip.y;
    const middleExtended = middleTip.y < middlePip.y;
    const ringExtended = ringTip.y < ringPip.y;
    const pinkyExtended = pinkyTip.y < pinkyPip.y;

    const thumbIndexDistance = Math.sqrt(
        Math.pow(thumbTip.x - indexTip.x, 2) + Math.pow(thumbTip.y - indexTip.y, 2)
    );
    const indexMiddleDistance = Math.sqrt(
        Math.pow(indexTip.x - middleTip.x, 2) + Math.pow(indexTip.y - middleTip.y, 2)
    );

    // Thumbs Up
    if (thumbExtended && !indexExtended && !middleExtended && !ringExtended && !pinkyExtended) {
        const isRightHand = handedness.label === 'Right';
        if ((isRightHand && thumbTip.x > thumbMcp.x) || (!isRightHand && thumbTip.x < thumbMcp.x)) {
            return { emoji: '👍', name: 'Thumbs Up' };
        }
    }

    // Peace Sign (index and middle extended, others closed)
    if (indexExtended && middleExtended && !ringExtended && !pinkyExtended) {
        if (indexMiddleDistance > 0.05) {
            return { emoji: '✌️', name: 'Peace Sign' };
        }
    }

    // Open Hand (all fingers extended)
    if (thumbExtended && indexExtended && middleExtended && ringExtended && pinkyExtended) {
        return { emoji: '✋', name: 'Open Hand' };
    }

    // Default
    return { emoji: '👋', name: 'Hand Detected' };
}

// Update emoji display
function updateEmoji(gesture) {
    detectedEmoji.textContent = gesture.emoji;
    gestureName.textContent = gesture.name;
    currentGesture = gesture;
}

// Speak gesture detection
function speakGesture(gesture) {
    // Only speak if it's a new gesture (not the same as last one)
    if (lastSpokenGesture === gesture.name) {
        return;
    }
    
    // Skip speaking for default/hand detected
    if (gesture.name === 'Hand Detected' || gesture.name === 'AWAITING INPUT') {
        return;
    }
    
    lastSpokenGesture = gesture.name;
    
    // Cancel any ongoing speech
    speechSynthesis.cancel();
    
    // Create speech messages based on gesture
    const messages = {
        'Thumbs Up': 'Thumbs up detected. Excellent work.',
        'Peace Sign': 'Peace sign identified. Mission approved.',
        'Open Hand': 'Open hand gesture detected. Ready for commands.'
    };
    
    const message = messages[gesture.name] || `${gesture.name} gesture detected.`;
    
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.rate = 0.9;
    utterance.pitch = 1.1;
    utterance.volume = 0.8;
    
    // Try to use a more robotic voice if available
    const voices = speechSynthesis.getVoices();
    const preferredVoice = voices.find(voice => 
        voice.name.includes('Google') || 
        voice.name.includes('Samantha') ||
        voice.name.includes('Alex')
    );
    if (preferredVoice) {
        utterance.voice = preferredVoice;
    }
    
    speechSynthesis.speak(utterance);
}

// Update status indicator
function updateStatus(status, handCount) {
    if (statusText) {
        let statusMessage = status;
        if (handCount > 0) {
            statusMessage += ` - ${handCount} HAND${handCount > 1 ? 'S' : ''} TRACKED`;
        }
        statusText.textContent = statusMessage;
    }
}

function speakSystemMessage(message) {
    if (!speechSynthesis) return;
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.rate = 0.9;
    utterance.pitch = 1.1;
    utterance.volume = 0.8;
    speechSynthesis.speak(utterance);
}

function initializeVoiceRecognition() {
    if (!SpeechRecognition) {
        console.warn('Speech recognition is not supported in this browser.');
        return;
    }

    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-US';

    recognition.onresult = handleVoiceCommand;
    recognition.onerror = (event) => {
        console.warn('Voice recognition error:', event.error);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
            voiceEnabled = false;
        }
    };
    recognition.onend = () => {
        if (voiceEnabled) {
            recognition.start();
        }
    };
}

function startVoiceRecognition() {
    if (!SpeechRecognition) return;
    if (!recognition) {
        initializeVoiceRecognition();
    }
    if (!recognition || voiceEnabled) return;

    try {
        recognition.start();
        voiceEnabled = true;
        speakSystemMessage('Voice control online. Say increase size or reduce size.');
    } catch (error) {
        console.warn('Unable to start voice recognition:', error);
        voiceEnabled = false;
    }
}

function stopVoiceRecognition() {
    if (!recognition) return;
    voiceEnabled = false;
    recognition.stop();
}

function handleVoiceCommand(event) {
    if (!event.results || event.results.length === 0) return;

    const transcript = event.results[event.results.length - 1][0].transcript.toLowerCase().trim();
    let responded = false;

    if (transcript.includes('increase') || transcript.includes('bigger') || transcript.includes('larger')) {
        overlayScaleFactor = Math.min(3, overlayScaleFactor + 0.2);
        speakSystemMessage('Increasing overlay size.');
        responded = true;
    } else if (
        transcript.includes('reduce') ||
        transcript.includes('smaller') ||
        transcript.includes('decrease')
    ) {
        overlayScaleFactor = Math.max(0.5, overlayScaleFactor - 0.2);
        speakSystemMessage('Reducing overlay size.');
        responded = true;
    }

    if (responded) {
        console.log(`Voice command processed: ${transcript}`);
    }
}

// Ensure we have enough overlay elements for all hands
function ensureOverlayElements(count) {
    while (overlayElements.length < count) {
        const overlay = document.createElement('div');
        overlay.className = 'emoji-overlay';
        emojiOverlaysContainer.appendChild(overlay);
        overlayElements.push(overlay);
    }
}

// Update emoji overlay position and size based on hand tracking
function updateEmojiOverlay(landmarks, gesture, handIndex) {
    if (!emojiOverlaysContainer || !videoElement || !canvasElement) return;
    if (handIndex >= overlayElements.length) return;
    
    const overlay = overlayElements[handIndex];
    
    // Get hand center position (using wrist as reference, or palm center)
    const wrist = landmarks[0];
    const indexMcp = landmarks[5];
    const pinkyMcp = landmarks[17];
    
    // Calculate palm center (average of wrist and MCP joints)
    // Flip X coordinate to match video flip
    const palmCenterX = 1 - ((wrist.x + indexMcp.x + pinkyMcp.x) / 3);
    const palmCenterY = (wrist.y + indexMcp.y + pinkyMcp.y) / 3;
    
    // Calculate hand size (distance between thumb and pinky MCP)
    const thumbMcp = landmarks[2];
    const handSpan = Math.sqrt(
        Math.pow(thumbMcp.x - pinkyMcp.x, 2) + 
        Math.pow(thumbMcp.y - pinkyMcp.y, 2)
    );
    
    // Alternative: use distance between index and pinky tips for more dynamic sizing
    const indexTip = landmarks[8];
    const pinkyTip = landmarks[20];
    const fingerSpan = Math.sqrt(
        Math.pow(indexTip.x - pinkyTip.x, 2) + 
        Math.pow(indexTip.y - pinkyTip.y, 2)
    );
    
    // Use the larger span for size calculation
    const sizeReference = Math.max(handSpan, fingerSpan);
    
    // Convert normalized coordinates (0-1) to pixel coordinates
    // Coordinates are relative to the video element
    const x = palmCenterX * canvasElement.width;
    const y = palmCenterY * canvasElement.height;
    
    // Calculate emoji size based on hand span
    // Spread fingers wider = larger emoji, bring fingers together = smaller emoji
    const baseSize = 100;
    const sizeMultiplier = Math.max(0.4, Math.min(3.0, sizeReference * 12));
    const emojiSize = baseSize * sizeMultiplier * overlayScaleFactor;
    
    // Update overlay position and size
    overlay.textContent = gesture.emoji;
    overlay.style.left = `${x}px`;
    overlay.style.top = `${y}px`;
    overlay.style.fontSize = `${emojiSize}px`;
    overlay.style.opacity = '1';
}

// Hide overlays for hands that are no longer detected
function hideUnusedOverlays(activeHandCount) {
    for (let i = activeHandCount; i < overlayElements.length; i++) {
        overlayElements[i].style.opacity = '0';
    }
}

// Hide all emoji overlays
function hideAllOverlays() {
    overlayElements.forEach(overlay => {
        overlay.style.opacity = '0';
    });
}

// Start camera
async function startCamera() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: 640,
                height: 480,
                facingMode: 'user'
            }
        });

        videoElement.srcObject = stream;
        
        videoElement.addEventListener('loadedmetadata', () => {
            canvasElement.width = videoElement.videoWidth;
            canvasElement.height = videoElement.videoHeight;
        });

        camera = new Camera(videoElement, {
            onFrame: async () => {
                await hands.send({ image: videoElement });
            },
            width: 640,
            height: 480
        });
        camera.start();

        startBtn.disabled = true;
        stopBtn.disabled = false;
        updateStatus('INITIALIZING', 0);
        startVoiceRecognition();
        
        // Speak activation message
        setTimeout(() => {
            speakSystemMessage('JARVIS system activated. Hand tracking online.');
            updateStatus('READY', 0);
        }, 1000);
    } catch (error) {
        console.error('Error accessing camera:', error);
        alert('Unable to access camera. Please check permissions.');
        updateStatus('ERROR', 0);
    }
}

// Stop camera
function stopCamera() {
    if (camera) {
        camera.stop();
        camera = null;
    }
    stopVoiceRecognition();
    if (videoElement.srcObject) {
        const tracks = videoElement.srcObject.getTracks();
        tracks.forEach(track => track.stop());
        videoElement.srcObject = null;
    }
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    updateEmoji({ emoji: '👋', name: 'SYSTEM OFFLINE' });
    hideAllOverlays();
    updateStatus('STANDBY', 0);
    startBtn.disabled = false;
    stopBtn.disabled = true;
    lastSpokenGesture = null;
    overlayScaleFactor = 1;
    
    // Speak deactivation message
    speechSynthesis.cancel();
    speakSystemMessage('System deactivated.');
}

// Event listeners
startBtn.addEventListener('click', startCamera);
stopBtn.addEventListener('click', stopCamera);

// Initialize on load
window.addEventListener('load', () => {
    initializeHands();
    initializeVoiceRecognition();
    // Load voices for speech synthesis
    if (speechSynthesis.onvoiceschanged !== undefined) {
        speechSynthesis.onvoiceschanged = () => {
            // Voices loaded
        };
    }
});

