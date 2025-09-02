# School Management System

A comprehensive React-based student management dashboard designed for school administrators and staff to efficiently manage student information, track academic performance, monitor attendance, and maintain family records.

## Features

### 📊 Dashboard & Analytics
- **Overview Statistics**: Total students, fee status, scholarship recipients
- **Category-based Filtering**: Parental employment, family structure, engagement, financial status
- **Performance Tracking**: Academic excellence, sports achievements, special needs
- **Visual Analytics**: Attendance graphs, academic progress charts

### 👥 Student Management
- **Comprehensive Student Profiles**: Personal info, contact details, photos
- **Multi-step Student Registration**: Guided 4-step process for adding new students
- **Advanced Search**: Search by name, index number, registration number, or class
- **Class-based Browsing**: Navigate students by grade and section

### 📚 Academic Tracking
- **Term-based Academic Records**: Track performance across multiple terms
- **Automatic Status Classification**: 
  - Academic Excellence (≥85%)
  - Above-Average Performance (70-84%)
  - Average Performance (50-69%)
  - Low Performance (<50%)
- **Progress Trend Analysis**: Track improvement or decline over time

### 📅 Attendance Management
- **Monthly Attendance Tracking**: Working days vs present days per month
- **Annual Attendance Calculation**: Automatic computation with color-coded indicators
- **Visual Attendance Graphs**: Monthly breakdown with performance indicators

### 👨‍👩‍👧‍👦 Family & Contact Information
- **Family Structure Tracking**: Parents, guardians, single-parent households
- **Employment Information**: Government, private sector, abroad, unemployed status
- **Contact Management**: Multiple contact numbers for parents/guardians
- **Guardian Support**: Special provisions for orphans and foster care situations

### 💰 Financial Management
- **Fee Status Tracking**: Paid, overdue status monitoring
- **Scholarship Management**: Track scholarship recipients
- **Financial Support Identification**: Flag students needing assistance

### 🤝 Parent Engagement
- **Meeting Attendance**: Track parent-teacher meeting participation
- **Event Participation**: Monitor school event attendance
- **Engagement Metrics**: Percentage-based participation rates

### 🏥 Special Needs & Medical
- **Learning Support**: Track students needing learning disability support
- **Behavioral Support**: Monitor behavioral counseling requirements
- **Medical Conditions**: Maintain comprehensive medical records

### 🏆 Excellence Tracking
- **Academic Excellence**: Automatic identification based on term averages
- **Sports Excellence**: Track athletic achievements and details
- **Other Achievements**: Monitor competitions, awards, and special recognition

## Technology Stack

- **Frontend**: React 18 with Hooks
- **Styling**: Tailwind CSS
- **Icons**: Lucide React
- **Backend**: Firebase (Firestore Database)
- **Authentication**: Firebase Auth
- **Image Handling**: Google Drive integration with fallback to UI Avatars

## Prerequisites

- Node.js (v14 or higher)
- npm or yarn package manager
- Firebase project with Firestore and Authentication enabled

## Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd school-management-system
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Firebase Setup**
   - Create a Firebase project at [Firebase Console](https://console.firebase.google.com/)
   - Enable Firestore Database
   - Enable Authentication (Email/Password)
   - Copy your Firebase configuration

4. **Environment Configuration**
   Create a `lib/firebase.js` file with your Firebase configuration:
   ```javascript
   import { initializeApp } from 'firebase/app';
   import { getFirestore } from 'firebase/firestore';
   import { getAuth } from 'firebase/auth';

   const firebaseConfig = {
     // Your Firebase config
   };

   const app = initializeApp(firebaseConfig);
   export const db = getFirestore(app);
   export const auth = getAuth(app);
   ```

5. **Start the development server**
   ```bash
   npm start
   ```

## Usage

### Authentication
- Access the login page
- Use authorized school email and password
- System supports "Remember me" functionality

### Adding Students
1. Click "Add New Student" button
2. Follow the 4-step process:
   - **Step 1**: Personal information and contact details
   - **Step 2**: Family structure and employment information
   - **Step 3**: Academic records, attendance, and parent engagement
   - **Step 4**: Financial status, special needs, and performance tracking

### Managing Students
- **View Profile**: Click the eye icon on any student card
- **Edit Information**: Click the edit icon to modify student details
- **Delete Student**: Click the delete icon (with confirmation)

### Navigation
- **Dashboard**: Overview of all statistics and categories
- **Search Students**: Find specific students using various criteria
- **Class Browser**: Navigate by grade and section

### Photo Management
- Supports direct image URLs
- Google Drive integration (set files to "Anyone with the link")
- Automatic fallback to generated avatars

## Data Structure

### Student Record Fields
- **Personal**: Name, registration number, class, date of birth, address
- **Contact**: Home phone, parent/guardian contact information
- **Family**: Parent status, employment details, guardian information
- **Academic**: Term averages, overall performance status
- **Attendance**: Monthly working/present days, annual percentage
- **Engagement**: Parent meeting/event participation counts
- **Financial**: Fee status, scholarship status, support needs
- **Medical**: Conditions, learning disabilities, behavioral support needs
- **Excellence**: Academic, sports, and other achievement tracking

### Firestore Collections
- `students`: Main student records
- Authentication handled by Firebase Auth

## Configuration

### Academic Status Thresholds
- **Excellence**: 85% and above
- **Above Average**: 70-84%
- **Average**: 50-69%
- **Low Performance**: Below 50%

### Attendance Indicators
- **Good**: 90% and above (Green)
- **Warning**: 75-89% (Yellow)
- **Poor**: Below 75% (Red)

### Parent Engagement Thresholds
- **Good Attendance**: 50% or higher participation rate

## Customization

### School Branding
- Update school name in header: `Hewavitharana Maha Vidyalaya`
- Replace logo: Update `/school-logo.png` in public folder
- Modify hero image: Update `/school-hero.jpg` for login page

### Academic Year Structure
- Modify `MONTHS` array for different academic calendars
- Adjust term structure in academic tracking

### Class Structure
- Update class options in dropdown menus
- Modify grade parsing logic for different naming conventions

## Deployment

### Firebase Hosting
1. Install Firebase CLI: `npm install -g firebase-tools`
2. Build the project: `npm run build`
3. Initialize Firebase: `firebase init`
4. Deploy: `firebase deploy`

### Other Hosting Services
- Build the project: `npm run build`
- Deploy the `build` folder to your hosting service

## Security

### Firestore Rules
```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /students/{document} {
      allow read, write: if request.auth != null;
    }
  }
}
```

### Authentication Rules
- Only authenticated users can access the system
- Implement role-based access if needed for multiple user types

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature-name`
3. Commit changes: `git commit -am 'Add feature'`
4. Push to branch: `git push origin feature-name`
5. Create Pull Request

## Support

### Common Issues
- **Photo not loading**: Ensure Google Drive files are set to "Anyone with the link"
- **Authentication errors**: Check Firebase configuration
- **Data not saving**: Verify Firestore rules and permissions

### Performance Tips
- Use pagination for large student datasets
- Implement lazy loading for images
- Consider data indexing for search functionality

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Acknowledgments

- Built with React and Firebase
- UI components styled with Tailwind CSS
- Icons provided by Lucide React
- Image fallbacks powered by UI Avatars API

---

For technical support or feature requests, please open an issue in the repository.
