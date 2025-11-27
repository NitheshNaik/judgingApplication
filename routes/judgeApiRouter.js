// routes/judgeApiRouter.js
const express = require("express");
const router = express.Router();
const db = require("../config/db_admin");

// Helper to get event_id from event_name
async function getEventIdByName(eventName) {
  const [rows] = await db.query(
    "SELECT event_id FROM events WHERE event_name = ?",
    [eventName]
  );
  if (!rows || rows.length === 0) return null;
  return rows[0].event_id;
}

// GETs the parameters for a given event
router.get("/parameters/:eventName", async (req, res) => {
  try {
    const eventName = req.params.eventName;
    const eventId = await getEventIdByName(eventName);
    if (!eventId) return res.status(404).json({ error: "Event not found" });

    const [params] = await db.query(
      "SELECT parameter_id, parameter_name, max_score FROM event_parameters WHERE event_id = ? ORDER BY parameter_id ASC",
      [eventId]
    );

    res.json(params || []);
  } catch (err) {
    console.error("Error fetching parameters:", err);
    res.status(500).json({ error: "DB error" });
  }
});

// GETs the list of students for a room and event, and checks if they have been scored
router.get("/students-by-room-event/:room/:eventName", async (req, res) => {
  try {
    const { room, eventName } = req.params;
    const eventId = await getEventIdByName(eventName);
    if (!eventId) return res.status(404).json({ error: "Event not found" });

    const sql = `SELECT
      se.unique_id,
      se.name,
      (CASE WHEN EXISTS (SELECT 1 FROM student_scores ss WHERE ss.student_id = se.unique_id AND ss.event_id = ?) THEN 1 ELSE 0 END) AS scored
    FROM
      schoolevents se
    WHERE
      se.room = ? AND se.event = ? AND se.unique_id IS NOT NULL AND se.unique_id != ''`;
    const [students] = await db.query(sql, [eventId, room, eventName]);
    res.json(students);
  } catch (err) {
    console.error("Error fetching students by room+event:", err);
    res.status(500).json({ error: "DB error" });
  }
});

// GETs the previously submitted scores for a single student
router.get("/student-scores/:studentId/:eventName", async (req, res) => {
  try {
    const { studentId, eventName } = req.params;
    const eventId = await getEventIdByName(eventName);
    if (!eventId) {
      return res.status(404).json({ error: "Event not found" });
    }

    const [scores] = await db.query(
      "SELECT parameter_id, score FROM student_scores WHERE student_id = ? AND event_id = ?",
      [studentId, eventId]
    );

    const scoresMap = scores.reduce((acc, row) => {
      acc[row.parameter_id] = row.score;
      return acc;
    }, {});

    res.json(scoresMap);
  } catch (err) {
    console.error("Error fetching student scores:", err);
    res.status(500).json({ error: "DB error" });
  }
});

// POSTs the scores and comments for a student
router.post("/submit-score", async (req, res) => {
  const { studentId, eventName, scores, comments } = req.body;

  if (!studentId || !eventName || !scores) {
    return res.status(400).json({ error: "Missing required data." });
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const eventId = await getEventIdByName(eventName);
    if (!eventId) {
      throw new Error("Event not found");
    }

    await connection.query(
      "DELETE FROM student_scores WHERE student_id = ? AND event_id = ?",
      [studentId, eventId]
    );

    const scoreInserts = Object.entries(scores).map(([parameter_id, score]) => {
      return connection.query(
        "INSERT INTO student_scores (student_id, event_id, parameter_id, score) VALUES (?, ?, ?, ?)",
        [studentId, eventId, parameter_id, score]
      );
    });
    await Promise.all(scoreInserts);

    await connection.query(
      "UPDATE schoolevents SET comments = ? WHERE unique_id = ?",
      [comments, studentId]
    );

    await connection.commit();
    res.json({ success: true, message: "Scores submitted successfully." });
  } catch (err) {
    await connection.rollback();
    console.error("Error submitting score:", err);
    res.status(500).json({ error: "Database operation failed." });
  } finally {
    connection.release();
  }
});

router.post("/close-room", async (req, res) => {
  try {
    if (!req.session || !req.session.user) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    const judgeId = req.session.user.id;

    // 1) Find the judge's assigned room via users table
    const [userRows] = await db.query(
      "SELECT room_id FROM users WHERE id = ?",
      [judgeId]
    );
    if (!userRows.length || !userRows[0].room_id) {
      return res.status(400).json({ error: "Judge has no assigned room" });
    }
    const roomId = userRows[0].room_id;

    // 2) Fetch the room info
    const [roomRows] = await db.query(
      "SELECT id, room_number, event_name, status FROM rooms WHERE id = ?",
      [roomId]
    );
    if (!roomRows.length) {
      return res.status(404).json({ error: "Room not found" });
    }
    const room = roomRows[0];

    // 3) Mark this judge as completed
    await db.query(
      "UPDATE users SET assignment_status = 'completed' WHERE id = ?",
      [judgeId]
    );

    // 4) Check if all judges for the same room are completed
    // (Assumes users table has room_id for judges assigned to this room)
    const [judgeStatuses] = await db.query(
      "SELECT assignment_status FROM users WHERE room_id = ? AND role = 'Judge'",
      [roomId]
    );

    const total = judgeStatuses.length;
    const completed = judgeStatuses.filter(
      (j) => j.assignment_status === "completed"
    ).length;
    const allCompleted = total > 0 && completed === total;

    if (allCompleted) {
      // 5) Close the room
      await db.query("UPDATE rooms SET status = 'closed' WHERE id = ?", [
        roomId,
      ]);

      // Redirect to confetti "closed" page
      return res.json({
        success: true,
        roomClosed: true,
        redirect: `/judge/room-closed?room=${encodeURIComponent(
          room.room_number
        )}`,
        message: "Room closed (all judges completed).",
      });
    }

    // Not all judges have completed yet
    return res.json({
      success: true,
      roomClosed: false,
      redirect: `/judge/room-closed?room=${encodeURIComponent(
        room.room_number
      )}&waiting=1`,
      message: "Your assignment marked as completed. Waiting for other judges.",
    });
  } catch (err) {
    console.error("Close room failed:", err);
    return res.status(500).json({ error: "DB error" });
  }
});

module.exports = router;
