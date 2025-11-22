const express = require('express')
const {open} = require('sqlite')
const sqlite3 = require('sqlite3')
const path = require('path')
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')

const databasePath = path.join(__dirname, 'hrms.db')
const app = express()
app.use(express.json())

let database = null

// Initialize DB & Server
const initializeDbAndServer = async () => {
  try {
    database = await open({
      filename: databasePath,
      driver: sqlite3.Database,
    })

    // Create tables if not exists
    await database.exec(`
      CREATE TABLE IF NOT EXISTS user (
        user_id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        email TEXT UNIQUE,
        password TEXT,
        role TEXT DEFAULT 'employee'
      );

      CREATE TABLE IF NOT EXISTS team (
        team_id INTEGER PRIMARY KEY AUTOINCREMENT,
        team_name TEXT UNIQUE
      );

      CREATE TABLE IF NOT EXISTS employee_team (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        team_id INTEGER,
        FOREIGN KEY (user_id) REFERENCES user(user_id),
        FOREIGN KEY (team_id) REFERENCES team(team_id)
      );
    `)

    app.listen(3000, () =>
      console.log('Server Running at http://localhost:3000/'),
    )
  } catch (error) {
    console.log(`DB Error: ${error.message}`)
    process.exit(1)
  }
}

initializeDbAndServer()

function authenticateToken(request, response, next) {
  let jwtToken
  const authHeader = request.headers['authorization']

  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }

  if (jwtToken === undefined) {
    response.status(401)
    response.send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'MY_SECRET_TOKEN', (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.userId = payload.userId
        next()
      }
    })
  }
}

// -------------------- LOGIN --------------------
app.post('/login/', async (request, response) => {
  const {email, password} = request.body

  const selectUserQuery = `
    SELECT * FROM user WHERE email = '${email}';
  `
  const user = await database.get(selectUserQuery)

  if (user === undefined) {
    response.status(400)
    response.send('Invalid user')
  } else {
    const isMatched = await bcrypt.compare(password, user.password)

    if (isMatched === true) {
      const payload = {userId: user.user_id}
      const jwtToken = jwt.sign(payload, 'MY_SECRET_TOKEN')
      response.send({jwtToken})
    } else {
      response.status(400)
      response.send('Invalid password')
    }
  }
})

// -------------------- REGISTER --------------------
app.post('/register/', async (req, res) => {
  const {name, email, password, role} = req.body

  const checkUserQuery = `
    SELECT * FROM user WHERE email = '${email}';
  `
  const existingUser = await database.get(checkUserQuery)

  if (existingUser !== undefined) {
    res.status(400)
    res.send('User already exists')
  } else if (password.length < 6) {
    res.status(400)
    res.send('Password is too short')
  } else {
    const hashedPassword = await bcrypt.hash(password, 10)
    const insertQuery = `
      INSERT INTO user (name, email, password, role)
      VALUES ('${name}', '${email}', '${hashedPassword}', '${role}');
    `
    await database.run(insertQuery)
    res.send('User created successfully')
  }
})

// -------------------- CREATE TEAM --------------------
app.post('/teams/', authenticateToken, async (req, res) => {
  const {teamName} = req.body

  const insertQuery = `
    INSERT INTO team (team_name)
    VALUES ('${teamName}');
  `
  try {
    await database.run(insertQuery)
    res.send('Team created successfully')
  } catch {
    res.status(400)
    res.send('Team already exists')
  }
})

// -------------------- GET ALL TEAMS --------------------
app.get('/teams/', authenticateToken, async (req, res) => {
  const query = `SELECT * FROM team;`
  const teams = await database.all(query)
  res.send(
    teams.map(t => ({
      teamId: t.team_id,
      teamName: t.team_name,
    })),
  )
})

// -------------------- GET ALL EMPLOYEES --------------------
app.get('/employees/', authenticateToken, async (req, res) => {
  const query = `SELECT user_id, name, email, role FROM user;`
  const employees = await database.all(query)

  res.send(
    employees.map(e => ({
      userId: e.user_id,
      name: e.name,
      email: e.email,
      role: e.role,
    })),
  )
})

// -------------------- ASSIGN EMPLOYEE TO TEAM --------------------
app.post('/assign/', authenticateToken, async (req, res) => {
  const {userId, teamId} = req.body

  const insertQuery = `
    INSERT INTO employee_team (user_id, team_id)
    VALUES (${userId}, ${teamId});
  `

  try {
    await database.run(insertQuery)
    res.send('Employee assigned to team')
  } catch {
    res.status(400)
    res.send('Assignment failed')
  }
})

// -------------------- TEAM EMPLOYEES --------------------
app.get('/teams/:teamId/employees/', authenticateToken, async (req, res) => {
  const {teamId} = req.params

  const query = `
    SELECT user.user_id, user.name, user.email
    FROM user
    JOIN employee_team ON user.user_id = employee_team.user_id
    WHERE employee_team.team_id = ${teamId};
  `

  const employees = await database.all(query)

  res.send(
    employees.map(e => ({
      userId: e.user_id,
      name: e.name,
      email: e.email,
    })),
  )
})

// -------------------- REMOVE EMPLOYEE FROM TEAM --------------------
app.delete('/assign/', authenticateToken, async (req, res) => {
  const {userId, teamId} = req.body

  const deleteQuery = `
    DELETE FROM employee_team
    WHERE user_id = ${userId} AND team_id = ${teamId};
  `
  await database.run(deleteQuery)
  res.send('Assignment removed')
})

module.exports = app
