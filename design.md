# Design System: Umingle

## Global Theme
- **Style:** Modern, minimalist Dark Mode.
- **Typography:** Primary font is `Montserrat`, sans-serif.

## Color Palette
- **Background (Body):** `#121212` (Deep Dark)
- **Container/Card Background:** `#1E1E1E` (Elevated Dark)
- **Primary Accent (Buttons/Active states):** `#6366F1` (Indigo/Purple)
- **Danger/Disconnect:** `#EF4444` (Red)
- **Text Primary:** `#F3F4F6` (Off-white)
- **Text Secondary:** `#9CA3AF` (Light Gray)

## Geometry & Layout
- **Containers:** Rounded corners (`border-radius: 16px`).
- **Video Layout:** 
  - **Remote Video:** Takes up the majority of the screen area, object-fit: cover, rounded corners.
  - **Local Video:** Picture-in-Picture (PIP) style. Positioned at the bottom-right corner, smaller size, slightly elevated with a subtle box-shadow. Fliped horizontally (mirrored) for natural UX.
- **Controls:** A floating action bar at the bottom center containing buttons for:
  - Toggle Camera (Icon)
  - Toggle Microphone (Icon)
  - Next/Skip/Disconnect (Prominent button)

## Interactions
- Hover effects on buttons (slight scale up, color brighten).
- Smooth transitions for video streams appearing.