const bcrypt = require("bcryptjs");
const connectDB = require("./config/db");
const { User, Donation, Request, Notification, Achievement } = require("./models/models");

async function seed() {
  // Enforce DB fallback check
  await connectDB();

  console.log("Clearing existing database records...");
  await User.deleteMany({});
  await Donation.deleteMany({});
  await Request.deleteMany({});
  await Notification.deleteMany({});
  await Achievement.deleteMany({});

  console.log("Seeding fresh records...");

  const salt = await bcrypt.genSalt(10);
  const password = await bcrypt.hash("Password123!", salt);
  const adminPassword = await bcrypt.hash("AdminPassword123!", salt);

  // 1. Create Admin
  const admin = await User.create({
    name: "Dr. Rafiqul Islam",
    email: "admin@bloodlink.edu",
    password: adminPassword,
    studentId: "ADMIN-01",
    department: "Medical Center",
    session: "N/A",
    bloodGroup: "B+",
    gender: "Male",
    phone: "+8801711223344",
    role: "Admin",
    availabilityStatus: "Busy",
    totalDonations: 0,
    eligibleAfter: new Date()
  });

  // 2. Create Donors
  const donorsData = [
    { name: "Anisur Rahman", email: "anis@cse.bloodlink.edu", bloodGroup: "A+", studentId: "202114001", department: "CSE", session: "2021-22", gender: "Male", phone: "+8801811223344", totalDonations: 4 },
    { name: "Tahmid Hasan", email: "tahmid@cse.bloodlink.edu", bloodGroup: "O+", studentId: "202114022", department: "CSE", session: "2021-22", gender: "Male", phone: "+8801911223344", totalDonations: 6 },
    { name: "Nabila Afrin", email: "nabila@bba.bloodlink.edu", bloodGroup: "B+", studentId: "202212045", department: "BBA", session: "2022-23", gender: "Female", phone: "+8801511223344", totalDonations: 2 },
    { name: "Sajid Ahmed", email: "sajid@eee.bloodlink.edu", bloodGroup: "O-", studentId: "202016012", department: "EEE", session: "2020-21", gender: "Male", phone: "+8801311223344", totalDonations: 5 },
    { name: "Sadia Islam", email: "sadia@law.bloodlink.edu", bloodGroup: "AB+", studentId: "202318089", department: "Law", session: "2023-24", gender: "Female", phone: "+8801411223344", totalDonations: 1 },
    { name: "Tanvir Hossain", email: "tanvir@ce.bloodlink.edu", bloodGroup: "A-", studentId: "202215003", department: "Civil", session: "2022-23", gender: "Male", phone: "+8801611223344", totalDonations: 3 },
    { name: "Fariha Rahman", email: "fariha@bba.bloodlink.edu", bloodGroup: "AB-", studentId: "202112099", department: "BBA", session: "2021-22", gender: "Female", phone: "+8801722334455", totalDonations: 0 }
  ];

  const createdDonors = [];
  for (const d of donorsData) {
    const lastDate = new Date();
    // last donation 100 days ago
    lastDate.setDate(lastDate.getDate() - 100);

    // Set next eligible date to lastDonation + 90 days (10 days ago, meaning eligible now!)
    const eligibleAfter = new Date(lastDate);
    eligibleAfter.setDate(eligibleAfter.getDate() + 90);

    const user = await User.create({
      name: d.name,
      email: d.email,
      password: password,
      studentId: d.studentId,
      department: d.department,
      session: d.session,
      bloodGroup: d.bloodGroup,
      gender: d.gender,
      phone: d.phone,
      role: "Donor",
      availabilityStatus: "Available",
      lastDonationDate: lastDate,
      totalDonations: d.totalDonations,
      eligibleAfter: eligibleAfter,
      medicalNotes: "No pre-existing medical conditions."
    });
    createdDonors.push(user);
  }

  // 3. Create Recipient
  const recipient = await User.create({
    name: "Kamrul Hasan",
    email: "kamrul@bba.bloodlink.edu",
    password: password,
    studentId: "202212111",
    department: "BBA",
    session: "2022-23",
    bloodGroup: "O+",
    gender: "Male",
    phone: "+8801555443322",
    role: "Recipient",
    availabilityStatus: "Busy",
    totalDonations: 0,
    eligibleAfter: new Date()
  });

  // 4. Create Historical Donations & Achievements
  for (const donor of createdDonors) {
    if (donor.totalDonations > 0) {
      for (let i = 0; i < donor.totalDonations; i++) {
        const dDate = new Date();
        dDate.setDate(dDate.getDate() - (100 + i * 110)); // spread donations historically
        await Donation.create({
          donorId: donor._id,
          donationDate: dDate,
          verificationStatus: "Approved",
          notes: `Regular university donation campaign - round ${i + 1}`
        });
      }

      // Add appropriate badges
      if (donor.totalDonations >= 1) {
        await Achievement.create({
          userId: donor._id,
          badgeName: "First Donation",
          icon: "award",
          description: "Successfully saved a life for the first time!"
        });
      }
      if (donor.totalDonations >= 3) {
        await Achievement.create({
          userId: donor._id,
          badgeName: "Lifesaver",
          icon: "shield",
          description: "Completed 3 blood donations on campus!"
        });
      }
      if (donor.totalDonations >= 5) {
        await Achievement.create({
          userId: donor._id,
          badgeName: "Emergency Hero",
          icon: "heart",
          description: "Completed 5+ blood donations! A true campus hero."
        });
      }
    }
  }

  // 5. Create some Requests (Active and Fulfilled)
  await Request.create({
    requesterId: recipient._id,
    bloodGroup: "A+",
    hospital: "Combined Military Hospital (CMH)",
    location: "Dhaka Cantonment",
    urgency: "High",
    contactPhone: "+8801555443322",
    notes: "Emergency lung surgery, needs 2 bags of A+ blood by tomorrow morning.",
    status: "Active"
  });

  await Request.create({
    requesterId: recipient._id,
    bloodGroup: "O+",
    hospital: "Kurmitola General Hospital",
    location: "Airport Road, Dhaka",
    urgency: "Critical",
    contactPhone: "+8801555443322",
    notes: "Road accident victim in ICU. Urgent blood transfusion required.",
    status: "Active"
  });

  await Request.create({
    requesterId: recipient._id,
    bloodGroup: "O-",
    hospital: "Dhaka Medical College Hospital",
    location: "Shahbagh, Dhaka",
    urgency: "Medium",
    contactPhone: "+8801999887766",
    notes: "Thalassemia patient regular transfusion.",
    status: "Fulfilled"
  });

  console.log("Database successfully seeded!");
  console.log("Default Admin Account:");
  console.log("  Email: admin@bloodlink.edu");
  console.log("  Password: AdminPassword123!");
  console.log("Default User Account:");
  console.log("  Email: anis@cse.bloodlink.edu");
  console.log("  Password: Password123!");
  process.exit(0);
}

seed().catch(err => {
  console.error("Seeding failed:", err);
  process.exit(1);
});
